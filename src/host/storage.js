import { constants, promises as fs } from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

export const WORKFLOW_VERSION = 1
export const WORKFLOW_DIR_PARTS = ['.dsh', 'workflows']
export const MAX_WORKFLOW_BYTES = 2 * 1024 * 1024
export const WORKFLOW_ROLES = ['captain', 'leader', 'worker']
export const DEFAULT_ROLE = 'worker'

const FILE_NAME_RE = /^[A-Za-z0-9._-]+\.json$/
const SAFE_ID_RE = /[^A-Za-z0-9._-]+/g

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

export function workflowsDir(projectPath) {
  return path.join(path.resolve(projectPath), ...WORKFLOW_DIR_PARTS)
}

export function draftsDir(projectPath) {
  return path.join(workflowsDir(projectPath), '.drafts')
}

export function safeFileBase(id) {
  const base = String(id ?? '').replace(SAFE_ID_RE, '_').replace(/^\.+/, '').slice(0, 80)
  return base || 'workflow'
}

function workflowFileName(id) {
  const base = safeFileBase(id)
  if (base === id) return `${base}.json`
  const digest = createHash('sha256').update(id, 'utf16le').digest('hex')
  return `wf-${digest}.json`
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

/**
 * Convert untrusted JSON into the workflow shape while collecting structural
 * problems separately. Field-level completeness and DAG checks happen in
 * validateWorkflow so callers can report every problem at once.
 */
export function normalizeWorkflow(raw, options = {}) {
  const errors = []
  const fileName = typeof options.fileName === 'string' ? options.fileName : null
  const fileBase = fileName ? fileName.replace(/\.json$/i, '') : ''
  const source = isObject(raw) ? raw : {}
  if (!isObject(raw)) errors.push('工作流文件内容不是 JSON 对象')

  if (source.version !== undefined && source.version !== WORKFLOW_VERSION) {
    errors.push(`不支持的 workflow 版本：${String(source.version)}`)
  }
  if (source.id !== undefined && typeof source.id !== 'string') errors.push('workflow id 必须是字符串')
  if (source.name !== undefined && typeof source.name !== 'string') errors.push('workflow name 必须是字符串')

  let id = text(source.id)
  if (!id) id = fileBase || `wf-${randomUUID().slice(0, 8)}`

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

  const nodeIds = new Set()
  const nodeById = new Map()
  let captainCount = 0
  for (let index = 0; index < workflow.nodes.length; index += 1) {
    const node = workflow.nodes[index]
    const label = node.name.trim() || node.id || `第 ${index + 1} 个节点`
    if (!node.id) errors.push(`节点「${label}」缺少 ID`)
    else if (nodeIds.has(node.id)) errors.push(`节点 ID 重复：${node.id}`)
    else nodeIds.add(node.id)
    if (node.id && !nodeById.has(node.id)) nodeById.set(node.id, node)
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
  const adjacency = new Map([...nodeIds].map(id => [id, []]))
  const indegree = new Map([...nodeIds].map(id => [id, 0]))
  for (let index = 0; index < workflow.edges.length; index += 1) {
    const edge = workflow.edges[index]
    if (edge.id && edgeIds.has(edge.id)) errors.push(`连线 ID 重复：${edge.id}`)
    edgeIds.add(edge.id)
    const label = edge.id || `第 ${index + 1} 条连线`
    if (!edge.source || !edge.target) {
      errors.push(`连线「${label}」缺少起点或终点`)
      continue
    }
    if (!nodeIds.has(edge.source)) errors.push(`连线「${label}」的起点节点不存在`)
    if (!nodeIds.has(edge.target)) errors.push(`连线「${label}」的终点节点不存在`)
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
    while (reachQueue.length > 0) {
      const id = reachQueue.shift()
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
  let visited = 0
  while (queue.length > 0) {
    const id = queue.shift()
    visited += 1
    for (const target of adjacency.get(id) ?? []) {
      const next = (indegree.get(target) ?? 0) - 1
      indegree.set(target, next)
      if (next === 0) queue.push(target)
    }
  }
  if (visited !== nodeIds.size) errors.push('工作流存在循环依赖，不能有环')

  return { ok: errors.length === 0, errors }
}

export function serializeWorkflow(workflow) {
  const stored = {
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
    createdAt: workflow.createdAt ?? new Date().toISOString(),
    updatedAt: workflow.updatedAt ?? new Date().toISOString(),
  }
  return `${JSON.stringify(stored, null, 2)}\n`
}

function brokenWorkflow(fileName, message, mtime = null) {
  const base = fileName.replace(/\.json$/i, '')
  const stamp = mtime instanceof Date && !Number.isNaN(mtime.getTime()) ? mtime.toISOString() : null
  return {
    version: WORKFLOW_VERSION,
    id: base,
    name: base,
    description: '',
    nodes: [],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    createdAt: stamp,
    updatedAt: stamp,
    fileName,
    valid: false,
    errors: [message],
  }
}

export async function listWorkflows(projectPath) {
  const project = path.resolve(projectPath)
  const dir = workflowsDir(project)
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return { ok: true, project, dir, workflows: [] }
    }
    throw error
  }

  const files = entries
    .filter(entry => entry.isFile() && FILE_NAME_RE.test(entry.name))
    .map(entry => entry.name)
    .sort((left, right) => left.localeCompare(right))
  const workflows = []
  for (const fileName of files) {
    const filePath = path.join(dir, fileName)
    let stat
    try {
      stat = await fs.stat(filePath)
      if (stat.size > MAX_WORKFLOW_BYTES) {
        workflows.push(brokenWorkflow(fileName, `文件超过 ${MAX_WORKFLOW_BYTES / 1024 / 1024} MB 限制`, stat.mtime))
        continue
      }
      const raw = JSON.parse(await fs.readFile(filePath, 'utf8'))
      const normalized = normalizeWorkflow(raw, { fileName })
      const validation = validateWorkflow(normalized.workflow, normalized.errors)
      workflows.push({
        ...normalized.workflow,
        fileName,
        valid: validation.ok,
        errors: validation.errors,
      })
    } catch (error) {
      const message = error instanceof SyntaxError
        ? `JSON 解析失败：${error.message}`
        : `读取失败：${error instanceof Error ? error.message : String(error)}`
      workflows.push(brokenWorkflow(fileName, message, stat?.mtime))
    }
  }
  return { ok: true, project, dir, workflows }
}

async function writeDocument(filePath, workflow, { createOnly = false, signal } = {}) {
  signal?.throwIfAborted()
  const content = serializeWorkflow(workflow)
  if (Buffer.byteLength(content, 'utf8') > MAX_WORKFLOW_BYTES) {
    return { ok: false, errors: ['工作流文件超过 2 MB 限制'] }
  }
  const temporary = `${filePath}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`
  try {
    await fs.writeFile(temporary, content, 'utf8')
    signal?.throwIfAborted()
    if (createOnly) {
      // Publish a complete file only if the name is still free.
      try {
        await fs.link(temporary, filePath)
      } catch (error) {
        // Some removable and network volumes do not support hard links.
        if (!['ENOSYS', 'ENOTSUP', 'EOPNOTSUPP', 'EPERM'].includes(error.code)) throw error
        signal?.throwIfAborted()
        await fs.copyFile(temporary, filePath, constants.COPYFILE_EXCL)
      }
      return { ok: true }
    }
    try {
      await fs.rename(temporary, filePath)
    } catch (error) {
      if (!['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error
      // Windows may briefly lock a file. Keep the previous version until rename succeeds.
      await delay(40)
      signal?.throwIfAborted()
      await fs.rename(temporary, filePath)
    }
    return { ok: true }
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => {})
  }
}

export async function saveWorkflow(projectPath, input, { createOnly = false, signal } = {}) {
  signal?.throwIfAborted()
  const project = path.resolve(projectPath)
  let projectStat
  try {
    projectStat = await fs.stat(project)
  } catch {
    return { ok: false, errors: ['项目目录不存在'] }
  }
  if (!projectStat.isDirectory()) return { ok: false, errors: ['项目路径不是目录'] }

  let requestedFileName = null
  if (input && input.fileName !== undefined && input.fileName !== null) {
    if (typeof input.fileName !== 'string' || !FILE_NAME_RE.test(input.fileName)) {
      return { ok: false, errors: ['工作流文件名不合法'] }
    }
    requestedFileName = input.fileName
  }

  const normalized = normalizeWorkflow(input, { fileName: requestedFileName })
  const workflow = normalized.workflow
  const validation = validateWorkflow(workflow, normalized.errors)
  if (!validation.ok) return { ok: false, errors: validation.errors }

  const now = new Date().toISOString()
  if (!workflow.createdAt) workflow.createdAt = now
  workflow.updatedAt = now
  const dir = workflowsDir(project)
  signal?.throwIfAborted()
  await fs.mkdir(dir, { recursive: true })
  const existing = await listWorkflows(project)
  signal?.throwIfAborted()
  const legacy = `${safeFileBase(workflow.id)}.json`
  const ownsLegacy = existing.workflows.some(item => item.id === workflow.id && item.fileName === legacy)
  const fileName = requestedFileName ?? (ownsLegacy ? legacy : workflowFileName(workflow.id))
  const target = path.resolve(dir, fileName)
  const dirWithSeparator = `${path.resolve(dir)}${path.sep}`
  if (!target.startsWith(dirWithSeparator)) return { ok: false, errors: ['工作流路径越界'] }

  if (createOnly) {
    const ids = new Set(existing.workflows.map(item => item.id))
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (attempt > 0) workflow.id = `wf-${randomUUID().slice(0, 8)}`
      if (ids.has(workflow.id)) continue
      const newFile = workflowFileName(workflow.id)
      try {
        const result = await writeDocument(path.join(dir, newFile), workflow, { createOnly: true, signal })
        if (!result.ok) return result
        return { ok: true, workflow, fileName: newFile }
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
      }
    }
    return { ok: false, errors: ['无法为自动创建的 workflow 分配唯一文件名'] }
  }
  for (const other of existing.workflows) {
    if (other.fileName !== fileName && other.id === workflow.id) {
      return { ok: false, errors: [`工作流 ID 与现有文件 ${other.fileName} 冲突`] }
    }
  }
  try {
    const current = JSON.parse(await fs.readFile(target, 'utf8'))
    if (normalizeWorkflow(current, { fileName }).workflow.id !== workflow.id) {
      return { ok: false, errors: ['目标文件名已被另一个工作流占用'] }
    }
  } catch (error) {
    if (!error || error.code !== 'ENOENT') {
      if (error instanceof SyntaxError) {
        return { ok: false, errors: ['目标文件不是合法 JSON，请先在列表中删除或改名'] }
      }
      throw error
    }
  }

  const result = await writeDocument(target, workflow, { signal })
  if (!result.ok) return result
  return { ok: true, workflow, fileName }
}

export async function deleteWorkflow(projectPath, input) {
  const project = path.resolve(projectPath)
  const dir = workflowsDir(project)
  let fileName = null
  if (input && input.fileName !== undefined && input.fileName !== null) {
    if (typeof input.fileName !== 'string' || !FILE_NAME_RE.test(input.fileName)) {
      return { ok: false, errors: ['工作流文件名不合法'] }
    }
    fileName = input.fileName
  }
  if (!fileName && input && typeof input.id === 'string') {
    const listed = await listWorkflows(project)
    fileName = listed.workflows.find(item => item.id === input.id)?.fileName ?? null
  }
  if (!fileName) return { ok: true, deleted: null }
  const target = path.resolve(dir, fileName)
  if (!target.startsWith(`${path.resolve(dir)}${path.sep}`)) {
    return { ok: false, errors: ['工作流路径越界'] }
  }
  try {
    await fs.unlink(target)
    return { ok: true, deleted: fileName }
  } catch (error) {
    if (error && error.code === 'ENOENT') return { ok: true, deleted: null }
    throw error
  }
}

function draftBase(id) {
  const digest = createHash('sha256').update(id, 'utf16le').digest('hex')
  return `visual-workflow-draft-${digest}`
}

function approvalPath(dir, id, revision) {
  if (!/^\d+-[a-f0-9]+$/.test(revision)) throw new Error('草稿版本无效')
  return path.join(dir, `${draftBase(id)}-${revision}.json`)
}

async function editableDraftPath(dir, id) {
  const legacy = path.join(dir, `${safeFileBase(id)}.json`)
  // Old filenames were lossy. Only reuse a legacy file owned by this ID.
  try {
    const raw = JSON.parse(await fs.readFile(legacy, 'utf8'))
    if (raw?.id === id) return legacy
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error
  }
  return path.join(dir, `${draftBase(id)}.json`)
}

// Keep ID-only reads compatible while each approval owns an immutable file.
async function latestDraftPath(dir, id) {
  const editable = await editableDraftPath(dir, id)
  const prefix = `${draftBase(id)}-`
  const candidates = [editable]
  for (const name of await fs.readdir(dir)) {
    if (name.startsWith(prefix) && /^\d+-[a-f0-9]+\.json$/.test(name.slice(prefix.length))) {
      candidates.push(path.join(dir, name))
    }
  }
  if (candidates.length === 1) return editable
  let latest = editable
  let latestTime = -1
  for (const file of candidates) {
    try {
      const stat = await fs.stat(file)
      if (stat.mtimeMs >= latestTime) {
        latest = file
        latestTime = stat.mtimeMs
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  return latest
}

async function saveDraftDocument(projectPath, input, forApproval) {
  const project = path.resolve(projectPath)
  const normalized = normalizeWorkflow(input)
  const workflow = normalized.workflow
  const validation = validateWorkflow(workflow, normalized.errors)
  if (!validation.ok) return { ok: false, errors: validation.errors }
  const now = new Date().toISOString()
  if (!workflow.createdAt) workflow.createdAt = now
  workflow.updatedAt = now
  const dir = draftsDir(project)
  await fs.mkdir(dir, { recursive: true })
  const revision = forApproval ? `${Date.now()}-${randomUUID().replaceAll('-', '')}` : undefined
  const target = revision
    ? approvalPath(dir, workflow.id, revision)
    : await editableDraftPath(dir, workflow.id)
  if (!target.startsWith(`${path.resolve(dir)}${path.sep}`)) return { ok: false, errors: ['草稿路径越界'] }
  const result = await writeDocument(target, workflow, { createOnly: forApproval })
  if (!result.ok) return result
  return { ok: true, workflow, fileName: path.basename(target), draft: true, revision }
}

/**
 * Captain edits are stored outside the runnable workflow directory until the
 * user explicitly approves using them.
 */
export async function saveDraft(projectPath, input, { forApproval = false } = {}) {
  const project = path.resolve(projectPath)
  try {
    const stat = await fs.stat(project)
    if (!stat.isDirectory()) return { ok: false, errors: ['项目路径不是目录'] }
  } catch {
    return { ok: false, errors: ['项目目录不存在'] }
  }
  return saveDraftDocument(project, input, forApproval)
}

export async function loadDraft(projectPath, id) {
  const project = path.resolve(projectPath)
  try {
    const filePath = await latestDraftPath(draftsDir(project), id)
    const raw = JSON.parse(await fs.readFile(filePath, 'utf8'))
    const normalized = normalizeWorkflow(raw, { fileName: path.basename(filePath) })
    const validation = validateWorkflow(normalized.workflow, normalized.errors)
    return {
      ok: validation.ok,
      workflow: { ...normalized.workflow, valid: validation.ok, errors: validation.errors, draft: true },
      errors: validation.errors,
    }
  } catch (error) {
    if (error && error.code === 'ENOENT') return { ok: false, missing: true, errors: ['草稿不存在'] }
    return { ok: false, errors: [error instanceof Error ? error.message : String(error)] }
  }
}

export async function deleteDraft(projectPath, id, revision) {
  const project = path.resolve(projectPath)
  try {
    const dir = draftsDir(project)
    const target = revision ? approvalPath(dir, id, revision) : await latestDraftPath(dir, id)
    await fs.unlink(target)
    return { ok: true, deleted: path.basename(target) }
  } catch (error) {
    if (error && error.code === 'ENOENT') return { ok: true, deleted: null }
    throw error
  }
}

export async function loadRunnableWorkflows(projectPath) {
  const listed = await listWorkflows(projectPath)
  return {
    ...listed,
    workflows: listed.workflows.filter(workflow => workflow.valid && workflow.nodes.length > 0),
  }
}
