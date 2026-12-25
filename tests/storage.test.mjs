import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  deleteWorkflow,
  listWorkflows,
  loadRunnableWorkflows,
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
    nodes: [node('a', 'A'), node('b', 'B')],
    edges: [{ id: 'e1', source: 'a', target: 'b' }],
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

test('validateWorkflow accepts a DAG and rejects cycles and missing node fields', () => {
  const valid = validateWorkflow(workflow({
    nodes: [node('a', 'A'), node('b', 'B'), node('c', 'C'), node('d', 'D')],
    edges: [
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e2', source: 'a', target: 'c' },
      { id: 'e3', source: 'b', target: 'd' },
      { id: 'e4', source: 'c', target: 'd' },
    ],
  }))
  assert.equal(valid.ok, true)

  const cyclic = validateWorkflow(workflow({
    nodes: [node('a', 'A'), node('b', 'B'), node('c', 'C')],
    edges: [
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e2', source: 'b', target: 'c' },
      { id: 'e3', source: 'c', target: 'a' },
    ],
  }))
  assert.equal(cyclic.ok, false)
  assert.match(cyclic.errors.join('\n'), /循环依赖/)

  const incomplete = validateWorkflow(workflow({
    nodes: [node('a', 'A', { instruction: '   ', model: '' })],
    edges: [],
  }))
  assert.equal(incomplete.ok, false)
  assert.match(incomplete.errors.join('\n'), /缺少指令/)
  assert.match(incomplete.errors.join('\n'), /缺少模型/)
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
    nodes: [node('a', 'A', { instruction: '' }), node('b', 'B')],
  }))
  assert.equal(invalid.ok, false)
  assert.match(invalid.errors.join('\n'), /缺少指令/)
  assert.equal(await fs.readFile(filePath, 'utf8'), before)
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
