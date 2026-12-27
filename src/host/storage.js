import { constants, promises as fs } from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { mapLimit, messageOf } from './common.js'
import { WORKFLOW_VERSION, normalizeWorkflow, serializeWorkflow, validateWorkflow, workflowId } from './workflow.js'

export { DEFAULT_ROLE, WORKFLOW_ROLES, WORKFLOW_VERSION, normalizeWorkflow, serializeWorkflow, validateWorkflow } from './workflow.js'

export const WORKFLOW_DIR_PARTS = ['.dsh', 'workflows']
export const MAX_WORKFLOW_BYTES = 2 * 1024 * 1024

const FILE_NAME_RE = /^[A-Za-z0-9._-]+\.json$/
const SAFE_ID_RE = /[^A-Za-z0-9._-]+/g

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

export function listWorkflows(projectPath) {
  return readWorkflows(projectPath, { identitiesOnly: false })
}

async function readWorkflows(projectPath, { identitiesOnly }) {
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
  const workflows = await mapLimit(files, 4, async fileName => {
    const filePath = path.join(dir, fileName)
    let stat
    try {
      stat = await fs.stat(filePath)
      if (stat.size > MAX_WORKFLOW_BYTES) {
        return brokenWorkflow(fileName, `文件超过 ${MAX_WORKFLOW_BYTES / 1024 / 1024} MB 限制`, stat.mtime)
      }
      const raw = JSON.parse(await fs.readFile(filePath, 'utf8'))
      // Autosave checks ID ownership without rebuilding every other graph in the project.
      if (identitiesOnly) return { id: workflowId(raw, fileName), fileName }
      const normalized = normalizeWorkflow(raw, { fileName })
      const validation = validateWorkflow(normalized.workflow, normalized.errors)
      return {
        ...normalized.workflow,
        fileName,
        valid: validation.ok,
        errors: validation.errors,
      }
    } catch (error) {
      const message = error instanceof SyntaxError
        ? `JSON 解析失败：${error.message}`
        : `读取失败：${messageOf(error)}`
      return brokenWorkflow(fileName, message, stat?.mtime)
    }
  })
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

function prepareSave(input, fileName) {
  const normalized = normalizeWorkflow(input, { fileName })
  const workflow = normalized.workflow
  const validation = validateWorkflow(workflow, normalized.errors)
  if (!validation.ok) return { ok: false, errors: validation.errors }

  const now = new Date().toISOString()
  if (!workflow.createdAt) workflow.createdAt = now
  workflow.updatedAt = now
  return { ok: true, workflow }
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

  const prepared = prepareSave(input, requestedFileName)
  if (!prepared.ok) return prepared
  const { workflow } = prepared
  const dir = workflowsDir(project)
  signal?.throwIfAborted()
  await fs.mkdir(dir, { recursive: true })
  const existing = await readWorkflows(project, { identitiesOnly: true })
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
    if (workflowId(current, fileName) !== workflow.id) {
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
  const prepared = prepareSave(input)
  if (!prepared.ok) return prepared
  const { workflow } = prepared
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
    return { ok: false, errors: [messageOf(error)] }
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
