import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { modelCatalogResponse } from './catalog.js'
import {
  buildWorkflowAuthoringPrompt,
  recentConversationText,
} from './prompt.js'
import {
  normalizeWorkflow,
  validateWorkflow,
} from './storage.js'

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

export function parseGeneratedJson(text) {
  let source = String(text ?? '').trim()
  if (!source) throw new Error('模型没有返回内容')
  source = source.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim()
  try {
    return JSON.parse(source)
  } catch {
    const start = source.indexOf('{')
    const end = source.lastIndexOf('}')
    if (start >= 0 && end > start) {
      return JSON.parse(source.slice(start, end + 1))
    }
    throw new Error('模型输出不是合法 JSON')
  }
}

function selectionForAgent(agent, catalog) {
  const candidate = agent?.model?.current?.()
  if (!candidate || !candidate.provider || !candidate.model) return null
  const provider = catalog?.providers?.find(item => item.id === candidate.provider)
  const model = provider?.models?.find(item => item.id === candidate.model)
  if (!provider || !model) return null
  let reasoningEffort = candidate.reasoningEffort || null
  if (reasoningEffort && !(model.reasoningEfforts ?? []).some(effort => effort.id === reasoningEffort)) {
    reasoningEffort = null
  }
  return { provider: provider.id, model: model.id, reasoningEffort }
}

function unavailableModelErrors(nodes, catalog) {
  const providers = Array.isArray(catalog?.providers) ? catalog.providers : []
  if (providers.length === 0) return []
  const errors = []
  nodes.forEach((node, index) => {
    if (!node || typeof node !== 'object') return
    const label = String(node.name || node.id || `第 ${index + 1} 个节点`).trim()
    const provider = providers.find(item => item.id === node.provider)
    if (!provider) {
      errors.push(`节点「${label}」使用了不可用的模型供应商：${String(node.provider ?? '')}`)
      return
    }
    const model = (provider.models ?? []).find(item => item.id === node.model)
    if (!model) {
      errors.push(`节点「${label}」使用了不可用的模型：${provider.id}/${String(node.model ?? '')}`)
      return
    }
    if (node.reasoningEffort && !(model.reasoningEfforts ?? []).some(effort => effort.id === node.reasoningEffort)) {
      errors.push(`节点「${label}」的思考等级在 ${provider.id}/${model.id} 上不可用：${String(node.reasoningEffort)}`)
    }
  })
  return errors
}

/**
 * Normalize model-authored workflow JSON into a valid, executable workflow.
 * Layout, ids, and default model selection are filled in; role, graph, and
 * catalog constraints remain validated rather than invented.
 */
export function prepareGeneratedWorkflow(raw, { catalog, defaultSelection, taskText = '' } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['模型输出不是 JSON 对象'] }
  }
  const source = { ...raw }
  if (source.version === undefined) source.version = 1
  if (!source.id) source.id = `wf-${randomUUID().slice(0, 8)}`
  if (!source.name || typeof source.name !== 'string') {
    const title = String(taskText || '').replace(/\s+/g, ' ').trim().slice(0, 24)
    source.name = title ? `自动生成：${title}` : '自动生成工作流'
  }
  if (!source.description) source.description = '由当前对话模型作为队长自动创建。'
  if (!Array.isArray(source.nodes)) source.nodes = []
  if (!Array.isArray(source.edges)) source.edges = []

  const leaders = source.nodes.filter(node => node?.role === 'leader')
  const workers = source.nodes.filter(node => node?.role === 'worker')
  let leaderIndex = 0
  let workerIndex = 0
  source.nodes = source.nodes.map((node, index) => {
    if (!node || typeof node !== 'object') return node
    const next = { ...node }
    if (!next.provider && defaultSelection?.provider) next.provider = defaultSelection.provider
    if (!next.model && defaultSelection?.model) next.model = defaultSelection.model
    if (next.reasoningEffort === undefined) {
      const usesDefault = next.provider === defaultSelection?.provider && next.model === defaultSelection?.model
      next.reasoningEffort = usesDefault ? (defaultSelection.reasoningEffort || null) : null
    }
    if (!next.position || !Number.isFinite(next.position.x) || !Number.isFinite(next.position.y)) {
      if (next.role === 'captain') next.position = { x: 360, y: 40 }
      else if (next.role === 'leader') {
        next.position = { x: 100 + leaderIndex * 300, y: 240 }
        leaderIndex += 1
      } else {
        next.position = { x: 80 + workerIndex * 280, y: 450 }
        workerIndex += 1
      }
    }
    return next
  })
  if (!source.viewport || typeof source.viewport !== 'object') {
    source.viewport = { x: 40, y: 40, zoom: 0.9 }
  }
  const normalized = normalizeWorkflow(source)
  const validation = validateWorkflow(normalized.workflow, normalized.errors, { requireAtLeastOneNode: true })
  const errors = [...validation.errors, ...unavailableModelErrors(source.nodes, catalog)]
  if (!leaders.length) errors.push('自动生成的工作流至少需要一名领队')
  if (!workers.length) errors.push('自动生成的工作流至少需要一名普通 Agent')
  if (errors.length > 0) return { ok: false, errors }
  return { ok: true, workflow: normalized.workflow }
}

async function streamText(ctx, selection, prompt, signal) {
  const options = {
    provider: selection.provider,
    model: selection.model,
    system: prompt.system,
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt.user }] }],
    ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
    ...(signal ? { signal } : {}),
  }
  const blocks = []
  let deltas = ''
  let finish = null
  for await (const chunk of ctx.llm.stream(options)) {
    signal?.throwIfAborted()
    if (chunk?.type === 'block-end' && chunk.block?.type === 'text') {
      blocks.push(chunk.block.text)
    } else if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') {
      deltas += chunk.text
    } else if (chunk?.type === 'finish') {
      finish = chunk.reason
    }
  }
  if (finish && finish.kind !== 'stop' && finish.kind !== 'length') {
    const failure = finish.failure
    const detail = failure?.message || failure?.code || finish.kind
    throw new Error(`模型调用失败：${detail}`)
  }
  return blocks.length > 0 ? blocks.join('\n') : deltas
}

/**
 * Use the current conversation model to author a new workflow for the task.
 * Invalid JSON or invalid graphs are retried with the concrete validation
 * errors before giving up.
 */
export async function generateWorkflowDraft(ctx, agent, { project, taskText, signal }) {
  signal?.throwIfAborted()
  const llm = typeof ctx.get === 'function' ? ctx.get('llm') : ctx.llm
  if (!llm || typeof llm.stream !== 'function') {
    throw new Error('当前环境没有可用的 LLM 服务，无法自动创建 workflow')
  }
  const catalog = await modelCatalogResponse(ctx, project)
  signal?.throwIfAborted()
  const selection = selectionForAgent(agent, catalog)
  if (!selection) throw new Error('当前对话模型不可用或模型目录加载失败，请检查模型设置后重试。')

  const conversation = recentConversationText(agent)
  const projectName = path.basename(project)
  let previousOutput = ''
  let lastErrors = []
  for (let attempt = 0; attempt < 3; attempt += 1) {
    signal?.throwIfAborted()
    const prompt = buildWorkflowAuthoringPrompt({
      taskText,
      conversation,
      projectName,
      catalog,
      defaultSelection: selection,
      previousOutput: attempt === 0 ? '' : previousOutput.slice(0, 6000),
      validationErrors: attempt === 0 ? [] : lastErrors,
    })
    const output = await streamText({ llm }, selection, prompt, signal)
    signal?.throwIfAborted()
    previousOutput = output
    let raw
    try {
      raw = parseGeneratedJson(output)
    } catch (error) {
      lastErrors = [messageOf(error)]
      continue
    }
    const prepared = prepareGeneratedWorkflow(raw, { catalog, defaultSelection: selection, taskText })
    if (prepared.ok) {
      return { workflow: prepared.workflow, model: selection, raw: output, attempts: attempt + 1 }
    }
    lastErrors = prepared.errors
  }
  throw new Error(`自动生成 workflow 失败：${lastErrors.join('；') || '模型输出无法解析'}`)
}
