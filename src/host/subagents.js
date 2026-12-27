import { randomUUID } from 'node:crypto'
import { messageOf } from './common.js'
import { extractText } from './prompt.js'

export function abortError(signal) {
  const reason = signal?.reason
  if (reason instanceof Error) return reason
  return new Error('Aborted')
}

export function throwIfAborted(signal) {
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

export function formatError(error) {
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

// DSH resolves the tool's depth independently on each call. Bind the extra
// level to the reserved leader session before its first model step.
function bindLeaderDelegation(ctx, spec) {
  if (!ctx.on || !ctx.subagents.getProvider(spec.provider)?.continuable) return
  if (ctx.subagents.resolveMaxDepth?.() !== 1) return
  spec.childId = randomUUID()
  const disposers = []
  const unsubscribe = ctx.on('agent/created', ({ agent }) => {
    if (agent.id !== spec.childId || agent.session.header.delegationDepth !== 1) return
    const { tools, systemPrompt } = agent.ctx
    const inherited = tools.getRegistration('subagent', agent)
    if (!inherited || !tools.getRegistration('wait_agent', agent)) return
    const { description, name, prompt } = inherited.parameters?.properties ?? {}
    if (!description || !prompt) return
    disposers.push(tools.register({
      ...inherited,
      description: '创建临时普通 Agent，继承领队模型。使用 wait_agent 等待汇报。',
      parameters: {
        type: 'object',
        properties: { description, prompt, ...(name ? { name } : {}) },
        required: ['description', 'prompt'],
        additionalProperties: false,
      },
      async execute(args, exec) {
        if (exec.agent !== agent || !disposers.length || ctx.subagents.resolveMaxDepth() === 0) {
          throw new Error('当前会话无法委派临时普通 Agent')
        }
        exec.signal.throwIfAborted()
        if (typeof args?.description !== 'string' || !args.description.trim()
          || typeof args.prompt !== 'string' || !args.prompt.trim()
          || (args.name !== undefined && typeof args.name !== 'string')
          || Object.keys(args).some(key => !['description', 'name', 'prompt'].includes(key))) {
          throw new Error('临时普通 Agent 需要任务描述和完整指令，仅可额外指定名称')
        }
        const started = await ctx.subagents.startActivation({
          provider: spec.provider,
          parent: agent,
          label: args.description,
          ...(args.name === undefined ? {} : { name: args.name }),
          prompt: [{ type: 'text', text: args.prompt }],
          delivery: 'parent',
          signal: exec.signal,
          maxDepth: spec.maxDepth,
        })
        return { kind: 'activation', name: started.name }
      },
    }))
    disposers.push(systemPrompt.context({
      name: 'tool:subagent:depth',
      order: systemPrompt.getContextOrder('SUBAGENT_DELEGATION'),
      text: '当前领队可使用 subagent 委派一层普通 Agent，并使用 wait_agent 收集结果。',
    }))
  })
  return () => {
    unsubscribe()
    for (const dispose of disposers.reverse()) dispose()
    disposers.length = 0
  }
}

/**
 * Run one node as a real DSH subagent. Leaders receive a higher delegation cap
 * so they may create temporary ordinary workers through the standard
 * `subagent` tool; ordinary nodes keep the deployment's default cap.
 */
async function executeNode(ctx, agent, { workflow, node, prompt, project, signal, maxDepth }) {
  if (!node.instruction.trim()) return { ok: false, error: '节点缺少指令' }
  const controller = new AbortController()
  let releaseDelegation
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
    if (node.role === 'leader') releaseDelegation = bindLeaderDelegation(ctx, spec)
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
    releaseDelegation?.()
    signal?.removeEventListener('abort', onParentAbort)
    if (onPublishedAbort) signal?.removeEventListener('abort', onPublishedAbort)
  }
}

/**
 * Shared capacity-aware launcher. It counts both our active tasks and the
 * provider-reported running children, so parallel branches and dynamically
 * created workers all share the same DSH subagent limit.
 */
export function createNodeRunner(ctx, agent, { workflow, project, signal }) {
  const queue = []
  let head = 0
  let active = 0
  let retryTimer
  let disposed = false

  function dispose() {
    disposed = true
    clearTimeout(retryTimer)
    signal?.removeEventListener('abort', dispose)
    const error = abortError(signal)
    for (const item of queue.slice(head)) item.reject(error)
    queue.length = 0
    head = 0
  }
  signal?.addEventListener('abort', dispose, { once: true })

  async function launch(item) {
    active++
    try {
      item.resolve(await executeNode(ctx, agent, item.spec))
    } catch (error) {
      item.reject(error)
    } finally {
      active--
      pump()
    }
  }

  function pump() {
    if (disposed || retryTimer) return
    while (head < queue.length) {
      const { limit, running } = capacityOf(ctx, agent)
      if (limit <= 0) {
        queue[head++].resolve({ ok: false, error: '子 Agent 并发容量不足，无法启动节点' })
        continue
      }
      if (Math.max(running, active) >= limit) {
        // Local completions wake the queue directly. Poll only for external activity.
        if (!active) {
          retryTimer = setTimeout(() => {
            retryTimer = undefined
            pump()
          }, 120)
        }
        return
      }
      const item = queue[head]
      queue[head] = undefined
      head++
      void launch(item)
    }
    queue.length = 0
    head = 0
  }

  async function run(node, prompt, maxDepth) {
    const spec = { workflow, node, prompt, project, signal, maxDepth }
    while (true) {
      if (disposed || signal?.aborted) throw abortError(signal)
      const result = await new Promise((resolve, reject) => {
        queue.push({ spec, resolve, reject })
        pump()
      })
      if (!result.capacity) return result
      await delay(120, signal)
    }
  }

  return { run, dispose }
}
