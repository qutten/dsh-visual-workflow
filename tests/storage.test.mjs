import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  MAX_WORKFLOW_BYTES,
  deleteDraft,
  deleteWorkflow,
  draftsDir,
  listWorkflows,
  loadDraft,
  loadRunnableWorkflows,
  normalizeWorkflow,
  saveDraft,
  saveWorkflow,
  validateWorkflow,
  workflowsDir,
} from '../src/host/storage.js'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tempRoot = path.join(projectRoot, '.tmp')

function node(id, name, overrides = {}) {
  return {
    id,
    name,
    role: 'worker',
    instruction: `${name} 的指令`,
    provider: 'deepseek-official',
    model: 'deepseek-flash',
    reasoningEffort: null,
    position: { x: 0, y: 0 },
    ...overrides,
  }
}

function workflow(overrides = {}) {
  return {
    version: 1,
    id: 'wf-test',
    name: '测试工作流',
    description: '',
    nodes: [node('a', 'A', { role: 'captain' }), node('b', 'B', { role: 'leader' })],
    edges: [{ id: 'e1', source: 'a', target: 'b', sourcePort: 'bottom' }],
    viewport: { x: 0, y: 0, zoom: 1 },
    ...overrides,
  }
}

async function makeTempProject(t) {
  await fs.mkdir(tempRoot, { recursive: true })
  const dir = await fs.mkdtemp(path.join(tempRoot, 'storage-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  return dir
}

test('validateWorkflow accepts a hierarchical DAG and rejects cycles and missing fields', () => {
  const valid = validateWorkflow(workflow({
    nodes: [
      node('a', 'A', { role: 'captain' }),
      node('b', 'B', { role: 'leader' }),
      node('c', 'C', { role: 'leader' }),
      node('d', 'D', { role: 'worker' }),
    ],
    edges: [
      { id: 'e1', source: 'a', target: 'b', sourcePort: 'bottom' },
      { id: 'e2', source: 'a', target: 'c', sourcePort: 'right' },
      { id: 'e3', source: 'b', target: 'd', sourcePort: 'bottom' },
    ],
  }))
  assert.equal(valid.ok, true)

  const cyclic = validateWorkflow(workflow({
    nodes: [node('a', 'A', { role: 'captain' }), node('b', 'B', { role: 'leader' }), node('c', 'C', { role: 'worker' })],
    edges: [
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e2', source: 'b', target: 'c' },
      { id: 'e3', source: 'c', target: 'a' },
    ],
  }))
  assert.equal(cyclic.ok, false)
  assert.match(cyclic.errors.join('\n'), /循环依赖/)

  const incomplete = validateWorkflow(workflow({
    nodes: [node('a', 'A', { role: 'captain', instruction: '   ', model: '' })],
    edges: [],
  }))
  assert.equal(incomplete.ok, false)
  assert.match(incomplete.errors.join('\n'), /缺少指令/)
  assert.match(incomplete.errors.join('\n'), /缺少模型/)
})

test('role rules enforce one captain, upward reporting edges, and reachability', () => {
  const twoCaptains = validateWorkflow(workflow({
    nodes: [node('a', 'A', { role: 'captain' }), node('b', 'B', { role: 'captain' })],
    edges: [],
  }))
  assert.equal(twoCaptains.ok, false)
  assert.match(twoCaptains.errors.join('\n'), /只能有一个队长/)

  const noCaptain = validateWorkflow(workflow({
    nodes: [node('a', 'A', { role: 'leader' }), node('b', 'B', { role: 'worker' })],
    edges: [{ id: 'e1', source: 'a', target: 'b' }],
  }))
  assert.equal(noCaptain.ok, false)
  assert.match(noCaptain.errors.join('\n'), /需要一个队长/)

  const workerOut = validateWorkflow(workflow({
    nodes: [node('a', 'A', { role: 'captain' }), node('b', 'B', { role: 'worker' }), node('c', 'C', { role: 'worker' })],
    edges: [{ id: 'e1', source: 'a', target: 'b' }, { id: 'e2', source: 'b', target: 'c' }],
  }))
  assert.equal(workerOut.ok, false)
  assert.match(workerOut.errors.join('\n'), /普通 Agent.*不能作为连线起点/)

  const toCaptain = validateWorkflow(workflow({
    nodes: [node('a', 'A', { role: 'captain' }), node('b', 'B', { role: 'leader' })],
    edges: [{ id: 'e1', source: 'b', target: 'a' }],
  }))
  assert.equal(toCaptain.ok, false)
  assert.match(toCaptain.errors.join('\n'), /不能把.*连到队长/)

  const leaderToLeader = validateWorkflow(workflow({
    nodes: [node('a', 'A', { role: 'captain' }), node('b', 'B', { role: 'leader' }), node('c', 'C', { role: 'leader' })],
    edges: [{ id: 'e1', source: 'a', target: 'b' }, { id: 'e2', source: 'b', target: 'c' }],
  }))
  assert.equal(leaderToLeader.ok, false)
  assert.match(leaderToLeader.errors.join('\n'), /不能直接连接另一个领队/)

  const unreachable = validateWorkflow(workflow({
    nodes: [node('a', 'A', { role: 'captain' }), node('b', 'B', { role: 'leader' }), node('c', 'C', { role: 'worker' })],
    edges: [{ id: 'e1', source: 'b', target: 'c' }],
  }))
  assert.equal(unreachable.ok, false)
  assert.match(unreachable.errors.join('\n'), /未连接到队长/)
})

test('legacy role-less workflows migrate to captain, leader, and worker roles', () => {
  const legacy = {
    version: 1,
    id: 'wf-legacy',
    name: '旧版工作流',
    nodes: [
      { id: 'a', name: 'A', instruction: 'A', provider: 'p', model: 'm', position: { x: 0, y: 0 } },
      { id: 'b', name: 'B', instruction: 'B', provider: 'p', model: 'm', position: { x: 0, y: 0 } },
      { id: 'c', name: 'C', instruction: 'C', provider: 'p', model: 'm', position: { x: 0, y: 0 } },
    ],
    edges: [{ id: 'e1', source: 'a', target: 'b' }, { id: 'e2', source: 'b', target: 'c' }],
  }
  const normalized = normalizeWorkflow(legacy)
  assert.deepEqual(normalized.workflow.nodes.map(item => item.role), ['captain', 'leader', 'worker'])
  const validation = validateWorkflow(normalized.workflow, normalized.errors)
  assert.equal(validation.ok, true)
})

test('sourcePort and roles round-trip through save and list', async (t) => {
  const project = await makeTempProject(t)
  const saved = await saveWorkflow(project, workflow({
    nodes: [node('a', 'A', { role: 'captain' }), node('b', 'B', { role: 'leader' }), node('c', 'C', { role: 'worker' })],
    edges: [
      { id: 'e1', source: 'a', target: 'b', sourcePort: 'bottom' },
      { id: 'e2', source: 'b', target: 'c', sourcePort: 'right' },
    ],
  }))
  assert.equal(saved.ok, true)
  const disk = JSON.parse(await fs.readFile(path.join(workflowsDir(project), 'wf-test.json'), 'utf8'))
  assert.equal(disk.nodes[0].role, 'captain')
  assert.equal(disk.edges[0].sourcePort, 'bottom')
  const listed = await listWorkflows(project)
  assert.equal(listed.workflows[0].nodes[0].role, 'captain')
  assert.equal(listed.workflows[0].edges[0].sourcePort, 'bottom')
})

test('saveWorkflow writes one JSON file, lists it, and deletes it', async (t) => {
  const project = await makeTempProject(t)
  const saved = await saveWorkflow(project, workflow())
  assert.equal(saved.ok, true)
  assert.equal(saved.fileName, 'wf-test.json')
  const filePath = path.join(workflowsDir(project), 'wf-test.json')
  const disk = JSON.parse(await fs.readFile(filePath, 'utf8'))
  assert.equal(disk.id, 'wf-test')
  assert.equal(disk.nodes.length, 2)
  assert.equal(disk.fileName, undefined)

  const listed = await listWorkflows(project)
  assert.equal(listed.workflows.length, 1)
  assert.equal(listed.workflows[0].valid, true)
  assert.equal(listed.workflows[0].fileName, 'wf-test.json')

  const deleted = await deleteWorkflow(project, { fileName: 'wf-test.json' })
  assert.equal(deleted.ok, true)
  await assert.rejects(fs.access(filePath))
  const after = await listWorkflows(project)
  assert.equal(after.workflows.length, 0)
})

test('invalid edits do not overwrite the last valid workflow on disk', async (t) => {
  const project = await makeTempProject(t)
  const saved = await saveWorkflow(project, workflow())
  assert.equal(saved.ok, true)
  const filePath = path.join(workflowsDir(project), saved.fileName)
  const before = await fs.readFile(filePath, 'utf8')

  const invalid = await saveWorkflow(project, workflow({
    fileName: saved.fileName,
    nodes: [node('a', 'A', { role: 'captain', instruction: '' }), node('b', 'B', { role: 'leader' })],
  }))
  assert.equal(invalid.ok, false)
  assert.match(invalid.errors.join('\n'), /缺少指令/)
  assert.equal(await fs.readFile(filePath, 'utf8'), before)
})

test('failed Windows rename retries preserve the previous file and clean up temporary files', async t => {
  const project = await makeTempProject(t)
  const saved = await saveWorkflow(project, workflow())
  const dir = workflowsDir(project)
  const target = path.join(dir, saved.fileName)
  const before = await fs.readFile(target, 'utf8')
  t.mock.method(fs, 'rename', async () => {
    throw Object.assign(new Error('File locked'), { code: 'EPERM' })
  })
  await assert.rejects(saveWorkflow(project, workflow({ name: 'Edited' })), { code: 'EPERM' })
  assert.equal(await fs.readFile(target, 'utf8'), before)
  assert.deepEqual(await fs.readdir(dir), [saved.fileName])
})

test('exclusive creation on a volume without hard links cannot replace a competing file', async t => {
  const project = await makeTempProject(t)
  const other = workflow({ name: 'Concurrent save' })
  let inserted = false
  t.mock.method(fs, 'link', async (source, target) => {
    if (!inserted) {
      await fs.writeFile(target, JSON.stringify(other), { flag: 'wx' })
      inserted = true
    }
    throw Object.assign(new Error('Hard links unavailable'), { code: 'ENOTSUP' })
  })
  const saved = await saveWorkflow(project, workflow({ name: 'Generated' }), { createOnly: true })
  assert.equal(saved.ok, true)
  assert.notEqual(saved.workflow.id, other.id)
  const { workflows } = await listWorkflows(project)
  assert.equal(workflows.length, 2)
  assert.equal(workflows.find(item => item.id === other.id).name, other.name)
})

test('broken JSON files are listed as invalid and excluded from runnable workflows', async (t) => {
  const project = await makeTempProject(t)
  const dir = workflowsDir(project)
  await fs.mkdir(dir, { recursive: true })
  await fs.writeFile(path.join(dir, 'broken.json'), '{ not json', 'utf8')
  const saved = await saveWorkflow(project, workflow({ id: 'wf-good', name: '可用工作流' }))
  assert.equal(saved.ok, true)

  const listed = await listWorkflows(project)
  assert.equal(listed.workflows.length, 2)
  const broken = listed.workflows.find(item => item.fileName === 'broken.json')
  assert.equal(broken.valid, false)
  assert.match(broken.errors.join('\n'), /JSON 解析失败/)

  const runnable = await loadRunnableWorkflows(project)
  assert.deepEqual(runnable.workflows.map(item => item.id), ['wf-good'])
})

test('saveWorkflow rejects unsafe file names and duplicate workflow ids', async (t) => {
  const project = await makeTempProject(t)
  const unsafe = await saveWorkflow(project, workflow({ fileName: '../escape.json' }))
  assert.equal(unsafe.ok, false)
  assert.match(unsafe.errors.join('\n'), /文件名不合法/)

  const first = await saveWorkflow(project, workflow({ id: 'wf-dup' }))
  assert.equal(first.ok, true)
  const second = await saveWorkflow(project, workflow({ id: 'wf-dup', fileName: 'other.json' }))
  assert.equal(second.ok, false)
  assert.match(second.errors.join('\n'), /ID 与现有文件/)
})

test('draft reads, updates and deletion distinguish Chinese IDs and legacy files', async t => {
  const project = await makeTempProject(t)
  await fs.mkdir(draftsDir(project), { recursive: true })
  await fs.writeFile(path.join(draftsDir(project), '_.json'), JSON.stringify(workflow({ id: '设计' })))
  assert.equal((await loadDraft(project, '测试')).missing, true)
  assert.equal((await deleteDraft(project, '测试')).deleted, null)
  assert.equal((await loadDraft(project, '设计')).workflow.id, '设计')
  const ids = ['设计', '测试', '审核', '_']
  const results = await Promise.all(ids.map(id => saveDraft(project, workflow({ id }))))
  assert.ok(results.every(result => result.ok))
  assert.equal(new Set(results.map(result => result.fileName)).size, ids.length)
  await saveDraft(project, workflow({ id: '测试', name: '更新' }))
  assert.equal((await loadDraft(project, '测试')).workflow.name, '更新')
  await deleteDraft(project, '测试')
  assert.equal((await loadDraft(project, '测试')).missing, true)
  for (const id of ['设计', '审核', '_']) assert.equal((await loadDraft(project, id)).workflow.id, id)
})

test('ordinary edits stay independent of a pending approval for the same ID', async t => {
  const project = await makeTempProject(t)
  const pending = await saveDraft(project, workflow(), { forApproval: true })
  const edit = await saveDraft(project, workflow({ name: 'New edit' }))
  assert.notEqual(edit.fileName, pending.fileName)
  await deleteDraft(project, pending.workflow.id, pending.revision)
  assert.equal((await loadDraft(project, pending.workflow.id)).workflow.name, 'New edit')
})

test('duplicate edge IDs on distinct connections cannot replace a valid workflow', async t => {
  const project = await makeTempProject(t)
  const graph = workflow()
  assert.ok((await saveWorkflow(project, graph)).ok)
  graph.nodes.push(node('c', 'C'))
  graph.edges.push({ id: 'e1', source: 'b', target: 'c' })
  assert.match((await saveWorkflow(project, graph)).errors.join(' '), /连线 ID 重复/)
  assert.equal((await saveDraft(project, graph)).ok, false)
  assert.equal((await listWorkflows(project)).workflows[0].edges.length, 1)
})

test('captain drafts stay outside runnable workflows until promoted', async (t) => {
  const project = await makeTempProject(t)
  const draft = workflow({ id: 'wf-draft', name: '队长草稿' })
  const saved = await saveDraft(project, draft)
  assert.equal(saved.ok, true)
  assert.equal(saved.draft, true)
  assert.ok(saved.fileName.endsWith('.json'))

  const listed = await listWorkflows(project)
  assert.equal(listed.workflows.length, 0)
  const runnable = await loadRunnableWorkflows(project)
  assert.equal(runnable.workflows.length, 0)

  const loaded = await loadDraft(project, 'wf-draft')
  assert.equal(loaded.ok, true)
  assert.equal(loaded.workflow.name, '队长草稿')
  assert.equal(loaded.workflow.nodes[0].role, 'captain')
  assert.equal(loaded.workflow.edges[0].sourcePort, 'bottom')

  const invalid = await saveDraft(project, workflow({
    id: 'wf-draft-invalid',
    nodes: [node('a', 'A', { role: 'captain' }), node('b', 'B', { role: 'captain' })],
    edges: [],
  }))
  assert.equal(invalid.ok, false)
  assert.match(invalid.errors.join('\n'), /只能有一个队长/)

  const deleted = await deleteDraft(project, 'wf-draft')
  assert.equal(deleted.ok, true)
  assert.equal((await loadDraft(project, 'wf-draft')).missing, true)
  assert.equal((await fs.readdir(draftsDir(project))).length, 0)
})

test('null coordinates and viewport values are rejected instead of becoming zero', () => {
  const normalized = normalizeWorkflow({
    version: 1,
    id: 'wf-null-coords',
    name: '坐标校验',
    nodes: [node('a', 'A', { role: 'captain', position: { x: null, y: null } })],
    edges: [],
    viewport: { x: null, y: 0, zoom: 1 },
  })
  const validation = validateWorkflow(normalized.workflow, normalized.errors)
  assert.equal(validation.ok, false)
  assert.match(validation.errors.join('\n'), /缺少有效坐标/)
  assert.match(validation.errors.join('\n'), /viewport 无效/)
})

test('lossy IDs have distinct files and preserve legacy owners including inferred IDs', async t => {
  const project = await makeTempProject(t)
  const dir = workflowsDir(project)
  await fs.mkdir(dir, { recursive: true })
  const legacy = path.join(dir, '_.json')
  await fs.writeFile(legacy, JSON.stringify(workflow({ id: undefined })))
  for (const id of ['设计', '验收']) {
    assert.equal((await saveWorkflow(project, workflow({ id }))).ok, true)
  }
  assert.equal((await saveWorkflow(project, workflow({ id: '其他', fileName: '_.json' }))).ok, false)
  assert.deepEqual(new Set((await listWorkflows(project)).workflows.map(item => item.id)), new Set(['_', '设计', '验收']))
  await fs.writeFile(legacy, JSON.stringify(workflow({ id: '旧版' })))
  assert.equal((await saveWorkflow(project, workflow({ id: '旧版' }))).fileName, '_.json')
})

test('serialized UTF-8 size bounds all writes and preserves prior versions', async t => {
  const project = await makeTempProject(t)
  const original = workflow()
  await saveWorkflow(project, original)
  await saveDraft(project, original)
  const large = workflow({ description: '图'.repeat(Math.floor((MAX_WORKFLOW_BYTES - 700) / 3)) })
  assert.ok(Buffer.byteLength(JSON.stringify(large)) < MAX_WORKFLOW_BYTES)
  for (const result of [
    await saveWorkflow(project, large),
    await saveWorkflow(project, large, { createOnly: true }),
    await saveDraft(project, large, { forApproval: true }),
    await saveDraft(project, large),
  ]) {
    assert.equal(result.ok, false)
    assert.match(result.errors.join(), /2 MB/)
  }
  assert.equal((await loadRunnableWorkflows(project)).workflows.length, 1)
  assert.equal((await loadDraft(project, original.id)).workflow.description, original.description)
})

test('whitespace model fields invalidate both drafts and runnable files', async t => {
  const project = await makeTempProject(t)
  for (const field of ['model', 'provider']) {
    const graph = workflow()
    graph.nodes[0][field] = '  \t'
    assert.equal((await saveWorkflow(project, graph)).ok, false)
    assert.equal((await saveDraft(project, graph)).ok, false)
  }
})
