import { loadRunnableWorkflows } from './storage.js'
import {
  buildLeaderPrompt,
  buildWorkerPrompt,
  createWorkflowResultMessage,
  extractTaskText,
  extractText,
  roleLabel,
} from './prompt.js'

export const NO_WORKFLOW_LABEL = '不使用'
const HANDLED_MESSAGES_LIMIT = 1000
const handledMessages = new Map()

export function resetHandledTurnsForTests() {
  handledMessages.clear()
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

function warn(ctx, ...args) {
  try {
    if (ctx.logger && typeof ctx.logger.warn === 'function') ctx.logger.warn(...args)
    else console.warn(...args)
  } catch {
    // Logging must never break a turn.
  }
}

function abortError(signal) {
  const reason = signal?.reason
  if (reason instanceof Error) return reason
  return new Error('Aborted')
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError(signal)
}

function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError(signal))
      return
    }
    const timer = setTimeout(() => {
      cleanup()
      resolve()
    }, ms)
    const onAbort = () => {
      cleanup()
      reject(abortError(signal))
    }
    function cleanup() {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function isHumanMessage(message) {
  return Boolean(message && message.role === 'user' && message.source?.kind === 'user')
}

export function isSubagentAgent(agent) {
  const header = agent?.session?.header
  return header?.origin === 'subagent' || (header?.delegationDepth ?? 0) > 0
}

function markMessageHandled(key) {
  handledMessages.set(key, Date.now())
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

function pickSubagentProvider(ctx) {
  try {
    const spawn = ctx.subagents.getProvider('spawn')
    if (spawn && spawn.capabilities?.agentOptions) return 'spawn'
  } catch {
    // Fall through to the explicit error below.
  }
  return null
}

function isCapacityError(error) {
  const code = error && typeof error === 'object' ? error.code : undefined
  return code === 'ACTIVATION_LIMIT_REACHED'
    || code === 'CAPACITY_REACHED'
    || /ACTIVATION_LIMIT_REACHED/.test(messageOf(error))
}

function formatError(error) {
  if (!error) return '未知错误'
  const code = error && typeof error === 'object' && error.code ? `[${error.code}] ` : ''
  return `${code}${messageOf(error)}`
}

function capacityOf(ctx, agent) {
  try {
    const capacity = ctx.subagents.capacityOf(agent)
    if (capacity && Number.isFinite(capacity.limit) && Number.isFinite(capacity.running)) return capacity
  } catch {
    // Fall back to the configured limit when a provider cannot report capacity.
  }
  const configured = Number(ctx.subagents?.maxActiveSubagents)
  return { running: 0, limit: Number.isFinite(configured) && configured > 0 ? configured : 8 }
}

/**
 * Run one node as a real DSH subagent. Leaders receive a higher delegation cap
 * so they may create temporary ordinary workers through the standard
 * `subagent` tool; ordinary nodes keep the deployment's default cap.
 */
async function executeNode(ctx, agent, { workflow, node, prompt, project, signal, maxDepth }) {
  if (!node.instruction.trim()) return { ok: false, error: '节点缺少指令' }
  const controller = new AbortController()
  let activation = null
  let onPublishedAbort = null
  const onParentAbort = () => controller.abort(signal.reason)
  if (signal?.aborted) return { ok: false, aborted: true, error: '已取消' }
  signal?.addEventListener('abort', onParentAbort, { once: true })

  try {
    const provider = pickSubagentProvider(ctx)
    if (!provider) {
      return { ok: false, error: '当前 DSH 环境没有可用的 spawn 子 Agent 提供者，无法运行 workflow。' }
    }
    const agentOptions = {
      provider: node.provider,
      model: node.model,
      ...(node.reasoningEffort ? { reasoningEffort: node.reasoningEffort } : {}),
    }
    const spec = {
      provider,
      label: `${workflow.name} / ${node.name}`,
      parent: agent,
      prompt: [{ type: 'text', text: prompt }],
      signal: controller.signal,
      delivery: 'caller',
      cwd: project,
      agentOptions,
    }
    if (Number.isSafeInteger(maxDepth) && maxDepth >= 0) spec.maxDepth = maxDepth
    activation = await ctx.subagents.startActivation(spec)
    if (signal?.aborted) {
      void Promise.resolve(activation.dispose?.()).catch(() => {})
    } else {
      onPublishedAbort = () => {
        void Promise.resolve(activation.dispose?.()).catch(() => {})
      }
      signal?.addEventListener('abort', onPublishedAbort, { once: true })
    }

    const result = await activation.result
    if (signal?.aborted) return { ok: false, aborted: true, error: '已取消' }
    const output = extractText(result?.output)
    const stopReason = result?.stopReason ?? 'completed'
    if (stopReason !== 'completed') {
      return {
        ok: false,
        error: result?.diagnostic || `子 Agent 结束原因：${stopReason}`,
        partialOutput: output,
      }
    }
    return { ok: true, output }
  } catch (error) {
    if (signal?.aborted) return { ok: false, aborted: true, error: '已取消' }
    if (isCapacityError(error)) return { ok: false, capacity: true }
    return { ok: false, error: formatError(error) }
  } finally {
    signal?.removeEventListener('abort', onParentAbort)
    if (onPublishedAbort) signal?.removeEventListener('abort', onPublishedAbort)
  }
}

/**
 * Shared capacity-aware launcher. It counts both our active tasks and the
 * provider-reported running children, so parallel branches and dynamically
 * created workers all share the same DSH subagent limit.
 */
function createSubagentScheduler(ctx, agent, signal) {
  const queue = []
  const active = new Map()
  let nextId = 0
  let pumping = false
  const onAbort = () => {
    const error = abortError(signal)
    for (const item of queue.splice(0)) item.reject(error)
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  async function pump() {
    if (pumping) return
    pumping = true
    try {
      while (queue.length > 0) {
        throwIfAborted(signal)
        const capacity = capacityOf(ctx, agent)
        if (capacity.limit <= 0) {
          const item = queue.shift()
          item.resolve({ ok: false, error: '子 Agent 并发容量不足，无法启动节点' })
          continue
        }
        const occupied = Math.max(capacity.running, active.size)
        if (occupied >= capacity.limit) {
          if (active.size === 0) {
            await delay(120, signal)
            continue
          }
          await Promise.race([...active.values()].map(task => task.catch(() => {})))
          continue
        }
        const item = queue.shift()
        const id = ++nextId
        const task = Promise.resolve().then(item.fn).then(
          (value) => {
            active.delete(id)
            item.resolve(value)
            if (queue.length > 0) void pump()
          },
          (error) => {
            active.delete(id)
            item.reject(error)
            if (queue.length > 0) void pump()
          },
        )
        active.set(id, task)
      }
    } finally {
      pumping = false
    }
    if (queue.length > 0) void pump()
  }

  return {
    run(fn) {
      if (signal?.aborted) return Promise.reject(abortError(signal))
      return new Promise((resolve, reject) => {
        queue.push({ fn, resolve, reject })
        void pump().catch((error) => {
          if (signal?.aborted) {
            for (const item of queue.splice(0)) item.reject(error)
          }
        })
      })
    },
    dispose() {
      signal?.removeEventListener('abort', onAbort)
      const error = abortError(signal)
      for (const item of queue.splice(0)) item.reject(error)
    },
  }
}

async function runWithCapacity(scheduler, fn, signal) {
  while (true) {
    throwIfAborted(signal)
    const outcome = await scheduler.run(fn)
    if (outcome?.capacity && !signal?.aborted) {
      await delay(120, signal)
      continue
    }
    return outcome
  }
}

function failedBranch(node, outcome) {
  return {
    id: node.id,
    name: node.name,
    role: node.role,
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
  const byId = new Map(nodes.map(node => [node.id, node]))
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

  const children = new Map(nodes.map(node => [node.id, []]))
  const seenChildren = new Map(nodes.map(node => [node.id, new Set()]))
  for (const edge of workflow.edges ?? []) {
    if (!byId.has(edge.source) || !byId.has(edge.target) || edge.source === edge.target) continue
    const seen = seenChildren.get(edge.source)
    if (seen.has(edge.target)) continue
    seen.add(edge.target)
    children.get(edge.source).push(edge.target)
  }
  // A worker may be connected to the captain and to one or more leaders (the
  // graph rules allow it). It must still run exactly once: the first leader
  // that owns it is its supervisor; without a leader parent it reports to the
  // captain directly.
  const workerSupervisor = new Map()
  for (const node of nodes) {
    if (node.role !== 'worker') continue
    const leaderParent = nodes.find(candidate => (
      candidate.role === 'leader' && (children.get(candidate.id) ?? []).includes(node.id)
    ))
    workerSupervisor.set(node.id, leaderParent ? leaderParent.id : null)
  }
  const topLevel = (children.get(captain.id) ?? [])
    .map(id => byId.get(id))
    .filter(node => node && node.role !== 'captain')
    .filter(node => node.role !== 'worker' || !workerSupervisor.get(node.id))
  const topLevelIds = new Set(topLevel.map(node => node.id))

  const status = new Map(nodes.map(node => [node.id, { state: 'pending' }]))
  const branches = []
  const scheduler = createSubagentScheduler(ctx, agent, signal)

  const runNode = (node, prompt, maxDepth) => runWithCapacity(
    scheduler,
    () => executeNode(ctx, agent, { workflow, node, prompt, project, signal, maxDepth }),
    signal,
  )

  const runWorker = async (worker, supervisor) => {
    const prompt = buildWorkerPrompt({ workflow, worker, supervisor, taskText })
    const outcome = await runNode(worker, prompt)
    if (outcome.aborted) {
      status.set(worker.id, { state: 'failed', error: '已取消' })
      return { state: 'failed', error: '已取消', aborted: true }
    }
    if (outcome.ok) {
      const output = outcome.output ?? ''
      status.set(worker.id, { state: 'completed', output })
      return { state: 'completed', output }
    }
    const error = outcome.error || '未知错误'
    status.set(worker.id, { state: 'failed', error, ...(outcome.partialOutput ? { partialOutput: outcome.partialOutput } : {}) })
    return { state: 'failed', error, ...(outcome.partialOutput ? { partialOutput: outcome.partialOutput } : {}) }
  }

  const runLeaderBranch = async (leader) => {
    const workers = (children.get(leader.id) ?? [])
      .map(id => byId.get(id))
      .filter(node => node && node.role === 'worker' && workerSupervisor.get(node.id) === leader.id)
    const workerOutcomes = await Promise.all(workers.map(worker => runWorker(worker, leader)))
    throwIfAborted(signal)
    if (workerOutcomes.some(outcome => outcome.aborted)) throw abortError(signal)

    const workerResults = workers.map((worker, index) => ({ id: worker.id, ...workerOutcomes[index] }))
    const prompt = buildLeaderPrompt({ workflow, leader, captain, workers, workerResults, taskText })
    // Leader depth is 1; maxDepth 2 lets it create temporary ordinary children.
    const outcome = await runNode(leader, prompt, 2)
    if (outcome.aborted) {
      status.set(leader.id, { state: 'failed', error: '已取消' })
      throw abortError(signal)
    }
    const childReports = workers.map((worker, index) => ({
      id: worker.id,
      name: worker.name,
      role: 'worker',
      ...workerOutcomes[index],
    }))
    if (outcome.ok) {
      const output = outcome.output ?? ''
      status.set(leader.id, { state: 'completed', output })
      return {
        id: leader.id,
        name: leader.name,
        role: 'leader',
        state: 'completed',
        output,
        children: childReports,
      }
    }
    const error = outcome.error || '未知错误'
    status.set(leader.id, { state: 'failed', error, ...(outcome.partialOutput ? { partialOutput: outcome.partialOutput } : {}) })
    return {
      id: leader.id,
      name: leader.name,
      role: 'leader',
      state: 'failed',
      error,
      ...(outcome.partialOutput ? { partialOutput: outcome.partialOutput } : {}),
      children: childReports,
    }
  }

  const runTopBranch = async (node) => {
    if (node.role === 'leader') return runLeaderBranch(node)
    const outcome = await runWorker(node, captain)
    if (outcome.aborted) throw abortError(signal)
    return {
      id: node.id,
      name: node.name,
      role: node.role,
      ...outcome,
      children: [],
    }
  }

  try {
    const results = await Promise.all(topLevel.map(async node => {
      try {
        return await runTopBranch(node)
      } catch (error) {
        if (signal?.aborted) throw error
        const outcome = { ok: false, error: formatError(error) }
        status.set(node.id, { state: 'failed', error: outcome.error })
        return failedBranch(node, outcome)
      }
    }))
    throwIfAborted(signal)
    branches.push(...results)
  } finally {
    scheduler.dispose()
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
  const project = agent.session?.header?.cwd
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
