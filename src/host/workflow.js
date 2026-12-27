import { randomUUID } from 'node:crypto'

export const WORKFLOW_VERSION = 1
export const WORKFLOW_ROLES = ['captain', 'leader', 'worker']
export const DEFAULT_ROLE = 'worker'

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function text(value) {
  return typeof value === 'string' ? value : ''
}

function isoOrNull(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function finiteOrNull(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim() !== '') {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  }
  return null
}

function normalizeNode(raw, index, errors) {
  if (!isObject(raw)) {
    errors.push(`第 ${index + 1} 个节点不是对象`)
    return {
      id: '',
      name: '',
      role: '',
      instruction: '',
      provider: '',
      model: '',
      reasoningEffort: null,
      position: { x: 0, y: 0 },
    }
  }
  const rawPosition = raw.position
  const x = isObject(rawPosition) ? finiteOrNull(rawPosition.x) : null
  const y = isObject(rawPosition) ? finiteOrNull(rawPosition.y) : null
  if (x === null || y === null) errors.push(`第 ${index + 1} 个节点缺少有效坐标`)
  let role = ''
  if (raw.role !== undefined && raw.role !== null && raw.role !== '') {
    if (typeof raw.role !== 'string' || !WORKFLOW_ROLES.includes(raw.role)) {
      errors.push(`第 ${index + 1} 个节点的角色无效：${String(raw.role)}`)
    } else {
      role = raw.role
    }
  }
  return {
    id: text(raw.id),
    name: text(raw.name),
    role,
    instruction: typeof raw.instruction === 'string' ? raw.instruction : '',
    provider: text(raw.provider),
    model: text(raw.model),
    reasoningEffort: text(raw.reasoningEffort) || null,
    position: { x: x ?? 0, y: y ?? 0 },
  }
}

function normalizeEdge(raw, index, errors) {
  if (!isObject(raw)) {
    errors.push(`第 ${index + 1} 条连线不是对象`)
    return { id: '', source: '', target: '' }
  }
  const source = text(raw.source)
  const target = text(raw.target)
  return {
    id: text(raw.id) || `edge-${index}-${source}-${target}`,
    source,
    target,
    sourcePort: raw.sourcePort === 'bottom' ? 'bottom' : 'right',
  }
}

/**
 * Version-1 workflows had no roles. Keep them usable by treating the first
 * root as the captain, any other non-sink node as a leader, and the rest as
 * workers. Workflows that already name any role default the remaining nodes
 * to workers and are validated strictly.
 */
function applyRoles(nodes, edges) {
  if (nodes.length === 0) return
  const explicit = nodes.some(node => WORKFLOW_ROLES.includes(node.role))
  if (explicit) {
    for (const node of nodes) {
      if (!WORKFLOW_ROLES.includes(node.role)) node.role = DEFAULT_ROLE
    }
    return
  }
  const outdegree = new Map(nodes.map(node => [node.id, 0]))
  const indegree = new Map(nodes.map(node => [node.id, 0]))
  for (const edge of edges) {
    if (!outdegree.has(edge.source) || !indegree.has(edge.target) || edge.source === edge.target) continue
    outdegree.set(edge.source, outdegree.get(edge.source) + 1)
    indegree.set(edge.target, indegree.get(edge.target) + 1)
  }
  const captain = nodes.find(node => indegree.get(node.id) === 0) || nodes[0]
  for (const node of nodes) {
    if (node === captain) node.role = 'captain'
    else node.role = outdegree.get(node.id) > 0 ? 'leader' : 'worker'
  }
}

export function workflowId(raw, fileName) {
  const fileBase = typeof fileName === 'string' ? fileName.replace(/\.json$/i, '') : ''
  return text(raw?.id) || fileBase || `wf-${randomUUID().slice(0, 8)}`
}

/**
 * Convert untrusted JSON into the workflow shape while collecting structural
 * problems separately. Field-level completeness and DAG checks happen in
 * validateWorkflow so callers can report every problem at once.
 */
export function normalizeWorkflow(raw, options = {}) {
  const errors = []
  const source = isObject(raw) ? raw : {}
  if (!isObject(raw)) errors.push('工作流文件内容不是 JSON 对象')

  if (source.version !== undefined && source.version !== WORKFLOW_VERSION) {
    errors.push(`不支持的 workflow 版本：${String(source.version)}`)
  }
  if (source.id !== undefined && typeof source.id !== 'string') errors.push('workflow id 必须是字符串')
  if (source.name !== undefined && typeof source.name !== 'string') errors.push('workflow name 必须是字符串')

  const id = workflowId(source, options.fileName)

  if (source.nodes !== undefined && !Array.isArray(source.nodes)) errors.push('nodes 必须是数组')
  if (source.edges !== undefined && !Array.isArray(source.edges)) errors.push('edges 必须是数组')
  const rawNodes = Array.isArray(source.nodes) ? source.nodes : []
  const rawEdges = Array.isArray(source.edges) ? source.edges : []

  const nodes = rawNodes.map((node, index) => normalizeNode(node, index, errors))
  const edges = rawEdges.map((edge, index) => normalizeEdge(edge, index, errors))
  applyRoles(nodes, edges)

  let viewport = { x: 0, y: 0, zoom: 1 }
  if (source.viewport !== undefined) {
    const rawViewport = isObject(source.viewport) ? source.viewport : null
    const x = rawViewport ? finiteOrNull(rawViewport.x) : null
    const y = rawViewport ? finiteOrNull(rawViewport.y) : null
    const zoom = rawViewport ? finiteOrNull(rawViewport.zoom) : null
    if (x === null || y === null || zoom === null || zoom <= 0) {
      errors.push('viewport 无效')
    } else {
      viewport = { x, y, zoom }
    }
  }

  return {
    workflow: {
      version: WORKFLOW_VERSION,
      id,
      name: text(source.name),
      description: text(source.description),
      nodes,
      edges,
      viewport,
      createdAt: isoOrNull(source.createdAt),
      updatedAt: isoOrNull(source.updatedAt),
    },
    errors,
  }
}

/**
 * Validate field completeness and the acyclicity of the workflow graph.
 * @param {object} workflow - normalized workflow.
 * @param {string[]} [preErrors] - structural errors from normalizeWorkflow.
 * @param {{requireAtLeastOneNode?: boolean}} [options]
 */
export function validateWorkflow(workflow, preErrors = [], options = {}) {
  const errors = [...preErrors]
  if (!workflow.name.trim()) errors.push('工作流名称不能为空')
  if (options.requireAtLeastOneNode && workflow.nodes.length === 0) {
    errors.push('工作流至少需要一个 Agent 节点')
  }

  const nodeById = new Map()
  let captainCount = 0
  for (let index = 0; index < workflow.nodes.length; index += 1) {
    const node = workflow.nodes[index]
    const label = node.name.trim() || node.id || `第 ${index + 1} 个节点`
    if (!node.id) errors.push(`节点「${label}」缺少 ID`)
    else if (nodeById.has(node.id)) errors.push(`节点 ID 重复：${node.id}`)
    else nodeById.set(node.id, node)
    if (!node.name.trim()) errors.push(`节点「${label}」缺少名称`)
    if (!node.instruction.trim()) errors.push(`节点「${label}」缺少指令`)
    if (!node.provider?.trim()) errors.push(`节点「${label}」缺少模型供应商`)
    if (!node.model?.trim()) errors.push(`节点「${label}」缺少模型`)
    if (!WORKFLOW_ROLES.includes(node.role)) errors.push(`节点「${label}」缺少有效角色`)
    if (node.role === 'captain') captainCount += 1
  }
  if (workflow.nodes.length > 0) {
    if (captainCount === 0) errors.push('工作流需要一个队长节点')
    if (captainCount > 1) errors.push('一个工作流只能有一个队长节点')
  }

  const seenEdges = new Set()
  const edgeIds = new Set()
  const adjacency = new Map([...nodeById.keys()].map(id => [id, []]))
  const indegree = new Map([...nodeById.keys()].map(id => [id, 0]))
  for (let index = 0; index < workflow.edges.length; index += 1) {
    const edge = workflow.edges[index]
    if (edge.id && edgeIds.has(edge.id)) errors.push(`连线 ID 重复：${edge.id}`)
    edgeIds.add(edge.id)
    const label = edge.id || `第 ${index + 1} 条连线`
    if (!edge.source || !edge.target) {
      errors.push(`连线「${label}」缺少起点或终点`)
      continue
    }
    if (!nodeById.has(edge.source)) errors.push(`连线「${label}」的起点节点不存在`)
    if (!nodeById.has(edge.target)) errors.push(`连线「${label}」的终点节点不存在`)
    if (edge.source === edge.target) errors.push('不能把 Agent 连接到自身')
    const key = `${edge.source}\u0000${edge.target}`
    if (seenEdges.has(key)) errors.push('同一对节点之间不能重复连线')
    seenEdges.add(key)
    const sourceNode = nodeById.get(edge.source)
    const targetNode = nodeById.get(edge.target)
    if (sourceNode && targetNode) {
      if (targetNode.role === 'captain') {
        errors.push(`不能把「${sourceNode.name || sourceNode.id}」连到队长「${targetNode.name || targetNode.id}」：队长由当前主 Agent 承担，连线应从队长指向领队或普通 Agent`)
      } else if (sourceNode.role === 'worker') {
        errors.push(`普通 Agent「${sourceNode.name || sourceNode.id}」不能作为连线起点，只能向领队或队长负责`)
      } else if (sourceNode.role === 'leader' && targetNode.role === 'leader') {
        errors.push(`领队「${sourceNode.name || sourceNode.id}」不能直接连接另一个领队「${targetNode.name || targetNode.id}」，请连接到普通 Agent`)
      }
    }
    if (adjacency.has(edge.source) && adjacency.has(edge.target) && edge.source !== edge.target) {
      adjacency.get(edge.source).push(edge.target)
      indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1)
    }
  }

  if (captainCount === 1) {
    const captain = workflow.nodes.find(node => node.role === 'captain')
    const reached = new Set([captain.id])
    const reachQueue = [captain.id]
    for (const id of reachQueue) {
      for (const target of adjacency.get(id) ?? []) {
        if (!reached.has(target)) {
          reached.add(target)
          reachQueue.push(target)
        }
      }
    }
    for (const node of workflow.nodes) {
      if (node.role !== 'captain' && node.id && !reached.has(node.id)) {
        errors.push(`节点「${node.name || node.id}」未连接到队长，无法接受队长指令`)
      }
    }
  }

  const queue = []
  for (const [id, count] of indegree) if (count === 0) queue.push(id)
  for (const id of queue) {
    for (const target of adjacency.get(id) ?? []) {
      const next = (indegree.get(target) ?? 0) - 1
      indegree.set(target, next)
      if (next === 0) queue.push(target)
    }
  }
  if (queue.length !== nodeById.size) errors.push('工作流存在循环依赖，不能有环')

  return { ok: errors.length === 0, errors }
}

export function workflowDefinition(workflow) {
  return {
    version: WORKFLOW_VERSION,
    id: workflow.id,
    name: workflow.name,
    description: workflow.description ?? '',
    nodes: workflow.nodes.map(node => ({
      id: node.id,
      name: node.name,
      role: node.role,
      instruction: node.instruction,
      provider: node.provider,
      model: node.model,
      reasoningEffort: node.reasoningEffort || null,
      position: { x: node.position.x, y: node.position.y },
    })),
    edges: workflow.edges.map(edge => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourcePort: edge.sourcePort === 'bottom' ? 'bottom' : 'right',
    })),
    viewport: {
      x: workflow.viewport?.x ?? 0,
      y: workflow.viewport?.y ?? 0,
      zoom: workflow.viewport?.zoom ?? 1,
    },
  }
}

export function serializeWorkflow(workflow) {
  const stored = {
    ...workflowDefinition(workflow),
    createdAt: workflow.createdAt ?? new Date().toISOString(),
    updatedAt: workflow.updatedAt ?? new Date().toISOString(),
  }
  return `${JSON.stringify(stored, null, 2)}\n`
}
