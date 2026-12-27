import { abortError, createNodeRunner, formatError, throwIfAborted } from './subagents.js'
import { loadRunnableWorkflows } from './storage.js'
import { sessionProject } from './catalog.js'
import {
  buildLeaderPrompt,
  buildWorkerPrompt,
  createWorkflowResultMessage,
  extractTaskText,
  nameCounts,
} from './prompt.js'

export const NO_WORKFLOW_LABEL = '不使用'
const HANDLED_MESSAGES_LIMIT = 1000
const handledMessages = new Set()

export function resetHandledTurnsForTests() {
  handledMessages.clear()
}

function warn(ctx, ...args) {
  try {
    if (ctx.logger && typeof ctx.logger.warn === 'function') ctx.logger.warn(...args)
    else console.warn(...args)
  } catch {
    // Logging must never break a turn.
  }
}

function isHumanMessage(message) {
  return Boolean(message && message.role === 'user' && message.source?.kind === 'user')
}

export function isSubagentAgent(agent) {
  const header = agent?.session?.header
  return header?.origin === 'subagent' || (header?.delegationDepth ?? 0) > 0
}

function markMessageHandled(key) {
  handledMessages.add(key)
  while (handledMessages.size > HANDLED_MESSAGES_LIMIT) {
    const oldest = handledMessages.keys().next().value
    handledMessages.delete(oldest)
  }
}

function roleCounts(workflow) {
  const counts = { captain: 0, leader: 0, worker: 0 }
  for (const node of workflow.nodes ?? []) {
    if (Object.hasOwn(counts, node.role)) counts[node.role] += 1
  }
  return counts
}

export function describeWorkflow(workflow) {
  const counts = roleCounts(workflow)
  const base = `队长 ${counts.captain}、领队 ${counts.leader}、普通 ${counts.worker}，共 ${workflow.nodes.length} 个 Agent 节点、${workflow.edges.length} 条连线`
  const description = String(workflow.description ?? '').trim().replace(/[。.!！]+$/u, '')
  return description ? `${base}。${description.slice(0, 140)}` : base
}

export function buildWorkflowQuestion(workflows) {
  // Labels are the only value the question answer carries back, so they must
  // be unique even when a workflow name already looks like a suffixed label.
  const usedLabels = new Set()
  const labels = workflows.map(workflow => {
    const base = `使用：${workflow.name}`
    let label = base
    let suffix = 1
    while (usedLabels.has(label)) {
      suffix += 1
      label = `${base} (${suffix})`
    }
    usedLabels.add(label)
    return label
  })
  const options = workflows.map((workflow, index) => ({
    label: labels[index],
    description: describeWorkflow(workflow),
  }))
  options.push({
    label: NO_WORKFLOW_LABEL,
    description: '本次按普通对话处理，不运行 workflow。',
  })
  return {
    labels,
    question: {
      id: 'workflow-choice',
      header: 'Workflow',
      question: `当前项目有 ${workflows.length} 个可用的 workflow。本次任务要使用哪一个？`,
      detail: '队长由当前对话的主 Agent 担任并直接向你汇报；领队和普通 Agent 会作为真实 DSH 子 Agent 按层级执行。',
      options,
    },
  }
}

export function answerSelection(answer, questionId) {
  const item = answer?.answers?.find(entry => entry.id === questionId)
  if (!item) return null
  const selected = Array.isArray(item.selected) ? item.selected : []
  const value = selected[0] ?? item.custom
  return typeof value === 'string' ? value : null
}

export function pickWorkflowFromAnswer(workflows, labels, answer) {
  const chosenLabel = answerSelection(answer, 'workflow-choice')
  if (!chosenLabel || chosenLabel === NO_WORKFLOW_LABEL) return null
  const index = labels.indexOf(chosenLabel)
  return index >= 0 ? workflows[index] ?? null : null
}

function planBranches(nodes, edges, captain) {
  const byId = new Map(nodes.map(node => [node.id, node]))
  const children = new Map(nodes.map(node => [node, new Set()]))
  for (const { source, target } of edges) {
    const parent = byId.get(source)
    const child = byId.get(target)
    if (parent && child && parent !== child) children.get(parent).add(child)
  }

  // Preserve edge order, but assign shared workers in leader declaration order.
  const assigned = new Set()
  const teams = new Map()
  for (const leader of nodes) {
    if (leader.role !== 'leader') continue
    const workers = []
    for (const child of children.get(leader)) {
      if (child.role !== 'worker' || assigned.has(child)) continue
      assigned.add(child)
      workers.push(child)
    }
    teams.set(leader, workers)
  }
  const topLevel = [...children.get(captain)].filter(node => node.role !== 'captain' && !assigned.has(node))
  return { teams, topLevel }
}

function nodeReport(node, outcome) {
  const report = { id: node.id, name: node.name, role: node.role }
  if (outcome.ok) return { ...report, state: 'completed', output: outcome.output ?? '' }
  return {
    ...report,
    state: 'failed',
    error: outcome.error || '未知错误',
    ...(outcome.partialOutput ? { partialOutput: outcome.partialOutput } : {}),
  }
}

/**
 * Execute a workflow with the main Agent acting as captain. The captain is
 * never spawned as a subagent: its direct reports are leaders and ordinary
 * agents. Each leader's fixed ordinary children run first and report to the
 * leader; the leader then runs as a real DSH subagent (with one extra
 * delegation level) and may create additional temporary ordinary agents before
 * returning its final report to the captain.
 */
export async function runWorkflow(ctx, agent, workflow, options = {}) {
  const { project, taskText = '', signal } = options
  const nodes = workflow.nodes ?? []
  const captain = nodes.find(node => node.role === 'captain')
  if (!captain) {
    return {
      status: 'partial',
      completed: [],
      failed: [{ id: 'captain', error: '工作流缺少队长节点' }],
      skipped: [],
      sinks: [],
      branches: [],
      taskText,
    }
  }

  const { teams, topLevel } = planBranches(nodes, workflow.edges ?? [], captain)
  const counts = nameCounts(workflow)
  const topLevelIds = new Set(topLevel.map(node => node.id))

  const status = new Map()
  let branches
  const { run: runNode, dispose } = createNodeRunner(ctx, agent, { workflow, project, signal })

  async function runAndReport(node, prompt, maxDepth) {
    const outcome = await runNode(node, prompt, maxDepth)
    if (outcome.aborted) throw abortError(signal)
    const report = nodeReport(node, outcome)
    status.set(node.id, report)
    return report
  }

  function runWorker(worker, supervisor) {
    const prompt = buildWorkerPrompt({ workflow, counts, worker, supervisor, taskText })
    return runAndReport(worker, prompt)
  }

  async function runTopBranch(node) {
    if (node.role !== 'leader') {
      const report = await runWorker(node, captain)
      return { ...report, children: [] }
    }
    const workers = teams.get(node)
    const children = await Promise.all(workers.map(worker => runWorker(worker, node)))
    throwIfAborted(signal)
    const prompt = buildLeaderPrompt({
      workflow, counts, leader: node, captain, workers, workerResults: children, taskText,
    })
    // Depth 2 allows a leader to delegate one extra level.
    const report = await runAndReport(node, prompt, 2)
    return { ...report, children }
  }

  try {
    branches = await Promise.all(topLevel.map(async node => {
      try {
        return await runTopBranch(node)
      } catch (error) {
        if (signal?.aborted) throw error
        const outcome = { ok: false, error: formatError(error) }
        status.set(node.id, { state: 'failed', error: outcome.error })
        return nodeReport(node, outcome)
      }
    }))
    throwIfAborted(signal)
  } finally {
    dispose()
  }

  const completed = []
  const failed = []
  const skipped = []
  for (const node of nodes) {
    if (node.role === 'captain') continue
    const current = status.get(node.id)
    if (current?.state === 'completed') {
      completed.push({ id: node.id, output: current.output ?? '' })
    } else if (current?.state === 'failed') {
      failed.push({
        id: node.id,
        error: current.error || '未知错误',
        ...(current.partialOutput ? { partialOutput: current.partialOutput } : {}),
      })
    } else {
      skipped.push({ id: node.id, reason: topLevelIds.has(node.id) ? '未执行' : '未连接到队长或上级领队' })
    }
  }
  return {
    status: failed.length > 0 || skipped.length > 0 ? 'partial' : 'success',
    completed,
    failed,
    skipped,
    sinks: topLevel.map(node => node.id),
    branches,
    taskText,
  }
}

/**
 * Hand a completed workflow report to the main Agent as a new turn. Used by
 * `/workflow`, which executes in the command plane rather than `agent/pre-step`.
 */
export function submitWorkflowResultToAgent(agent, { workflow, execution, taskText = '' }) {
  const message = createWorkflowResultMessage({ workflow, execution, taskText })
  agent.followup(message)
  return message
}

/**
 * DSH agent/pre-step waterfall handler. It asks whenever a main-session step
 * claims a human user message that has not been handled yet, including
 * steering messages sent while the agent is busy.
 */
export async function handlePreStep(ctx, payload, next) {
  const { agent, messages, signal, turn } = payload ?? {}
  const humanMessages = Array.isArray(messages) ? messages.filter(isHumanMessage) : []
  if (humanMessages.length === 0) return next()
  if (!agent || isSubagentAgent(agent)) return next()
  const project = sessionProject(ctx, agent)
  if (!project) return next()

  // Agent id is the session id in DSH. Scope message ids to the session so a
  // forked or imported session that reuses a message id still gets asked.
  const sessionKey = String(agent.id ?? agent.session?.id ?? 'main')
  const messageKeys = humanMessages.map((message, index) => (
    `${sessionKey}:${message.id ? String(message.id) : `${String(turn)}:${index}`}`
  ))
  if (messageKeys.every(key => handledMessages.has(key))) return next()

  let listed
  try {
    listed = await loadRunnableWorkflows(project)
  } catch (error) {
    warn(ctx, '[visual-workflow] failed to read project workflows:', error)
    return next()
  }
  const workflows = listed.workflows
  if (workflows.length === 0) return next()

  // Another delivery may have claimed these messages while the files loaded.
  const pendingMessages = humanMessages.filter((_, index) => {
    const key = messageKeys[index]
    if (handledMessages.has(key)) return false
    markMessageHandled(key)
    return true
  })
  if (!pendingMessages.length) return next()
  const { labels, question } = buildWorkflowQuestion(workflows)
  let answer
  try {
    answer = await ctx.userQuestions.ask({
      agent,
      signal,
      questions: [question],
    })
  } catch (error) {
    if (signal?.aborted) throw error
    warn(ctx, '[visual-workflow] workflow selection question failed:', error)
    return next()
  }
  const chosen = pickWorkflowFromAnswer(workflows, labels, answer)
  if (!chosen) return next()

  const taskText = extractTaskText(pendingMessages)
  const execution = await runWorkflow(ctx, agent, chosen, { project, taskText, signal })
  throwIfAborted(signal)
  const base = await next()
  if (base?.kind !== 'enter') return base
  const resultMessage = createWorkflowResultMessage({ workflow: chosen, execution, taskText })
  return {
    ...base,
    messages: [...base.messages, resultMessage],
  }
}
