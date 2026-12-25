import { loadRunnableWorkflows } from './storage.js'
import {
  buildNodePrompt,
  createWorkflowResultMessage,
  extractTaskText,
  extractText,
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

function isSubagentAgent(agent) {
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

export function describeWorkflow(workflow) {
  const base = `包含 ${workflow.nodes.length} 个 Agent 节点、${workflow.edges.length} 条连线`
  const description = String(workflow.description ?? '').trim()
  return description ? `${base}。${description.slice(0, 140)}` : base
}

export function buildWorkflowQuestion(workflows) {
  const counts = new Map()
  for (const workflow of workflows) counts.set(workflow.name, (counts.get(workflow.name) ?? 0) + 1)
  const labels = workflows.map((workflow, index) => {
    const duplicate = (counts.get(workflow.name) ?? 0) > 1
    return `使用：${workflow.name}${duplicate ? ` (${index + 1})` : ''}`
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
      detail: '选择后会先按 DAG 并行运行子 Agent，再把结果交回当前 Agent 继续回答；也可以选择不使用。',
      options,
    },
  }
}

export function pickWorkflowFromAnswer(workflows, labels, answer) {
  const item = answer?.answers?.find(entry => entry.id === 'workflow-choice')
  if (!item) return null
  const selected = Array.isArray(item.selected) ? item.selected : []
  if (selected.includes(NO_WORKFLOW_LABEL)) return null
  const chosenLabel = selected[0] ?? item.custom
  if (typeof chosenLabel !== 'string') return null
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

async function executeNode(ctx, agent, { workflow, node, predecessors, taskText, project, signal }) {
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
    const prompt = buildNodePrompt({ workflow, node, predecessors, taskText })
    const agentOptions = {
      provider: node.provider,
      model: node.model,
      ...(node.reasoningEffort ? { reasoningEffort: node.reasoningEffort } : {}),
    }
    activation = await ctx.subagents.startActivation({
      provider,
      label: `${workflow.name} / ${node.name}`,
      parent: agent,
      prompt: [{ type: 'text', text: prompt }],
      signal: controller.signal,
      delivery: 'caller',
      cwd: project,
      agentOptions,
    })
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
 * Execute one workflow as a DAG of real DSH subagents. Nodes wait for all direct
 * predecessors; independent branches run in parallel up to DSH's capacity.
 * A failed node blocks only its descendants, so independent branches finish.
 */
export async function runWorkflow(ctx, agent, workflow, options = {}) {
  const { project, taskText = '', signal } = options
  const nodes = workflow.nodes
  const byId = new Map(nodes.map(node => [node.id, node]))
  const predecessors = new Map(nodes.map(node => [node.id, []]))
  const successors = new Map(nodes.map(node => [node.id, []]))
  const indegree = new Map(nodes.map(node => [node.id, 0]))
  for (const edge of workflow.edges) {
    if (!byId.has(edge.source) || !byId.has(edge.target) || edge.source === edge.target) continue
    successors.get(edge.source).push(edge.target)
    predecessors.get(edge.target).push(edge.source)
    indegree.set(edge.target, indegree.get(edge.target) + 1)
  }

  const status = new Map(nodes.map(node => [node.id, { state: 'pending' }]))
  const blocked = new Set()
  const pending = new Set(nodes.filter(node => indegree.get(node.id) === 0).map(node => node.id))
  const running = new Map()
  const order = new Map(nodes.map((node, index) => [node.id, index]))

  const sortPending = () => [...pending].sort((left, right) => {
    const a = byId.get(left)
    const b = byId.get(right)
    return (a.position?.y ?? 0) - (b.position?.y ?? 0)
      || (a.position?.x ?? 0) - (b.position?.x ?? 0)
      || (order.get(left) ?? 0) - (order.get(right) ?? 0)
  })

  const markDescendantsBlocked = (failedId) => {
    const failedName = byId.get(failedId)?.name ?? failedId
    const queue = [...(successors.get(failedId) ?? [])]
    const seen = new Set()
    while (queue.length > 0) {
      const id = queue.shift()
      if (seen.has(id)) continue
      seen.add(id)
      const current = status.get(id)
      if (current && (current.state === 'pending' || current.state === 'running')) {
        status.set(id, { state: 'skipped', reason: `前驱节点「${failedName}」失败` })
        pending.delete(id)
        blocked.add(id)
      }
      for (const next of successors.get(id) ?? []) queue.push(next)
    }
  }

  const finishCompleted = (id, output) => {
    status.set(id, { state: 'completed', output })
    for (const target of successors.get(id) ?? []) {
      const next = (indegree.get(target) ?? 0) - 1
      indegree.set(target, next)
      if (next === 0 && !blocked.has(target) && status.get(target)?.state === 'pending') {
        pending.add(target)
      }
    }
  }

  const finishFailed = (id, outcome) => {
    status.set(id, {
      state: 'failed',
      error: outcome.error || '未知错误',
      ...(outcome.partialOutput ? { partialOutput: outcome.partialOutput } : {}),
    })
    markDescendantsBlocked(id)
  }

  const launch = (node) => {
    const preds = (predecessors.get(node.id) ?? []).map(id => ({
      node: byId.get(id),
      output: status.get(id)?.output ?? '',
    }))
    return executeNode(ctx, agent, { workflow, node, predecessors: preds, taskText, project, signal })
      .then(outcome => ({ id: node.id, outcome }))
      .catch(error => ({ id: node.id, outcome: { ok: false, error: formatError(error) } }))
  }

  while (true) {
    throwIfAborted(signal)
    for (const id of [...pending]) {
      if (blocked.has(id) || status.get(id)?.state !== 'pending') pending.delete(id)
    }

    let capacityBlocked = false
    while (pending.size > 0) {
      const capacity = capacityOf(ctx, agent)
      if (capacity.limit <= 0) {
        for (const id of [...pending]) {
          pending.delete(id)
          finishFailed(id, { error: '子 Agent 并发容量不足，无法启动节点' })
        }
        break
      }
      // running.size covers our just-launched nodes even if the provider has not
      // updated its capacity counter yet; capacity.running covers other agents.
      const occupied = Math.max(capacity.running, running.size)
      const slots = Math.max(0, Math.min(capacity.limit - occupied, pending.size))
      if (slots <= 0) {
        capacityBlocked = true
        break
      }
      const ids = sortPending().slice(0, slots)
      for (const id of ids) {
        pending.delete(id)
        const node = byId.get(id)
        status.set(id, { state: 'running' })
        running.set(id, launch(node))
      }
    }

    if (running.size === 0) {
      if (pending.size === 0) break
      if (capacityBlocked) {
        await delay(120, signal)
        continue
      }
      break
    }

    const settled = await Promise.race([...running.values()])
    running.delete(settled.id)
    throwIfAborted(signal)
    if (settled.outcome.capacity) {
      status.set(settled.id, { state: 'pending' })
      pending.add(settled.id)
      await delay(120, signal)
      continue
    }
    if (settled.outcome.aborted) {
      status.set(settled.id, { state: 'failed', error: '已取消' })
      markDescendantsBlocked(settled.id)
      throw abortError(signal)
    }
    if (settled.outcome.ok) finishCompleted(settled.id, settled.outcome.output ?? '')
    else finishFailed(settled.id, settled.outcome)
  }

  throwIfAborted(signal)
  const completed = []
  const failed = []
  const skipped = []
  for (const node of nodes) {
    const current = status.get(node.id)
    if (current?.state === 'completed') {
      completed.push({ id: node.id, output: current.output ?? '' })
    } else if (current?.state === 'failed') {
      failed.push({
        id: node.id,
        error: current.error || '未知错误',
        ...(current.partialOutput ? { partialOutput: current.partialOutput } : {}),
      })
    } else if (current?.state === 'skipped') {
      skipped.push({ id: node.id, reason: current.reason || '前驱节点失败' })
    }
  }
  const sinks = nodes.filter(node => (successors.get(node.id) ?? []).length === 0).map(node => node.id)
  return {
    status: failed.length > 0 || skipped.length > 0 ? 'partial' : 'success',
    completed,
    failed,
    skipped,
    sinks,
  }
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

  const messageKeys = humanMessages.map((message, index) => (
    message.id ? String(message.id) : `${String(agent.id)}:${String(turn)}:${index}`
  ))
  const pendingKeys = messageKeys.filter(key => !handledMessages.has(key))
  if (pendingKeys.length === 0) return next()

  let listed
  try {
    listed = await loadRunnableWorkflows(project)
  } catch (error) {
    warn(ctx, '[visual-workflow] failed to read project workflows:', error)
    return next()
  }
  const workflows = listed.workflows
  if (workflows.length === 0) return next()

  for (const key of pendingKeys) markMessageHandled(key)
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

  const taskText = extractTaskText(messages)
  const execution = await runWorkflow(ctx, agent, chosen, { project, taskText, signal })
  throwIfAborted(signal)
  const base = await next()
  if (base?.kind !== 'enter') return base
  const resultMessage = createWorkflowResultMessage({ workflow: chosen, execution })
  return {
    ...base,
    messages: [...base.messages, resultMessage],
  }
}
