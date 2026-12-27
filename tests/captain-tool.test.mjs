import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  APPROVAL_QUESTION_ID,
  KEEP_DRAFT_LABEL,
  USE_REVISED_LABEL,
  executeWorkflowManage,
} from '../src/host/captain-tool.js'
import {
  listWorkflows,
  loadDraft,
  saveWorkflow,
} from '../src/host/storage.js'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tempRoot = path.join(projectRoot, '.tmp')

async function makeProject(t) {
  await fs.mkdir(tempRoot, { recursive: true })
  const dir = await fs.mkdtemp(path.join(tempRoot, 'captain-tool-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  return dir
}

function baseWorkflow(overrides = {}) {
  return {
    version: 1,
    id: 'wf-captain',
    name: '队长工具测试流',
    description: '初始版本',
    nodes: [
      { id: 'cap', name: '队长', role: 'captain', instruction: '综合汇报', provider: 'mock', model: 'mock-a', reasoningEffort: 'high', position: { x: 300, y: 20 } },
      { id: 'lead', name: '领队', role: 'leader', instruction: '原始领队职责', provider: 'mock', model: 'mock-a', reasoningEffort: 'high', position: { x: 260, y: 200 } },
      { id: 'w', name: '普通', role: 'worker', instruction: '原始普通职责', provider: 'mock', model: 'mock-a', reasoningEffort: 'high', position: { x: 260, y: 380 } },
    ],
    edges: [
      { id: 'e1', source: 'cap', target: 'lead', sourcePort: 'bottom' },
      { id: 'e2', source: 'lead', target: 'w', sourcePort: 'bottom' },
    ],
    viewport: { x: 0, y: 0, zoom: 1 },
    ...overrides,
  }
}

function makeAgent(project, overrides = {}) {
  return {
    id: 'main-session',
    session: {
      header: { cwd: project, origin: undefined, delegationDepth: 0, createdAt: 1 },
      deriveMessages: () => [
        { id: 'h1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '请执行队长优化后的任务' }] },
      ],
    },
    model: { current: () => ({ provider: 'mock', model: 'mock-a', reasoningEffort: 'high' }) },
    ...overrides,
  }
}

function makeRuntime(answer) {
  const started = []
  const asked = []
  const subagents = {
    maxActiveSubagents: 8,
    getProvider(name) {
      return name === 'spawn' ? { name: 'spawn', capabilities: { agentOptions: true, depthLimit: true } } : undefined
    },
    capacityOf() { return { running: 0, limit: 8 } },
    async startActivation(spec) {
      const nodeName = spec.label.split(' / ').pop()
      started.push({ spec, nodeName })
      return {
        childId: `child-${nodeName}`,
        name: nodeName,
        result: Promise.resolve({ output: [{ type: 'text', text: `${nodeName}-revised-output` }], stopReason: 'completed' }),
        async dispose() {},
      }
    },
  }
  const userQuestions = {
    async ask(request) {
      asked.push(request)
      const question = request.questions[0]
      const selected = typeof answer === 'function' ? answer(question) : answer
      return { answers: [{ id: question.id, selected: Array.isArray(selected) ? selected : [selected] }] }
    },
  }
  const ctx = { subagents, userQuestions, logger: { warn() {} }, get() { return undefined } }
  return { ctx, started, asked }
}

test('captain tool lists and returns workflow JSON', async (t) => {
  const project = await makeProject(t)
  assert.equal((await saveWorkflow(project, baseWorkflow())).ok, true)
  const runtime = makeRuntime(KEEP_DRAFT_LABEL)
  const agent = makeAgent(project)
  const exec = { agent, signal: new AbortController().signal }

  const listed = await executeWorkflowManage(runtime.ctx, { action: 'list' }, exec)
  assert.equal(listed.ok, true)
  assert.match(listed.text, /队长工具测试流/)
  assert.match(listed.text, /队长 1、领队 1、普通 1/)

  const got = await executeWorkflowManage(runtime.ctx, { action: 'get', workflowId: 'wf-captain' }, exec)
  assert.equal(got.ok, true)
  const parsed = JSON.parse(got.text)
  assert.equal(parsed.id, 'wf-captain')
  assert.equal(parsed.nodes[0].role, 'captain')
  assert.equal(parsed.edges[0].sourcePort, 'bottom')
  assert.equal(parsed.fileName, undefined)
})

test('captain save silently creates a draft, asks proactively, then promotes and runs when approved', async (t) => {
  const project = await makeProject(t)
  assert.equal((await saveWorkflow(project, baseWorkflow())).ok, true)
  const runtime = makeRuntime(USE_REVISED_LABEL)
  const agent = makeAgent(project)
  const exec = { agent, signal: new AbortController().signal }
  const revised = baseWorkflow({
    description: '队长优化后的版本',
    nodes: baseWorkflow().nodes.map(node => node.id === 'lead'
      ? { ...node, instruction: '修改后的领队职责' }
      : node),
  })

  const result = await executeWorkflowManage(runtime.ctx, {
    action: 'save',
    workflowId: 'wf-captain',
    workflowJson: JSON.stringify(revised),
    reason: '优化领队职责',
  }, exec)

  assert.equal(result.ok, true)
  assert.equal(result.draft, false)
  assert.equal(runtime.asked.length, 1)
  const question = runtime.asked[0].questions[0]
  assert.equal(question.id, APPROVAL_QUESTION_ID)
  assert.match(question.question, /是否使用修改后的版本/)
  assert.match(question.detail, /优化领队职责/)
  assert.deepEqual(question.options.map(option => option.label), [USE_REVISED_LABEL, KEEP_DRAFT_LABEL])

  const listed = await listWorkflows(project)
  assert.equal(listed.workflows.length, 1)
  assert.equal(listed.workflows[0].description, '队长优化后的版本')
  assert.equal(listed.workflows[0].nodes.find(node => node.id === 'lead').instruction, '修改后的领队职责')
  assert.equal((await loadDraft(project, 'wf-captain')).missing, true, 'approved draft should be promoted and removed')

  assert.deepEqual(runtime.started.map(item => item.nodeName).sort(), ['普通', '领队'].sort())
  const leaderStart = runtime.started.find(item => item.nodeName === '领队')
  assert.match(leaderStart.spec.prompt[0].text, /修改后的领队职责/)
  assert.equal(leaderStart.spec.maxDepth, 2)
  assert.match(result.text, /你是可视化工作流「队长工具测试流」的队长/)
  assert.match(result.text, /领队-revised-output/)
  assert.match(result.text, /普通-revised-output/)
})

test('captain save keeps the draft and leaves the published workflow unchanged when declined', async (t) => {
  const project = await makeProject(t)
  assert.equal((await saveWorkflow(project, baseWorkflow())).ok, true)
  const runtime = makeRuntime(KEEP_DRAFT_LABEL)
  const agent = makeAgent(project)
  const exec = { agent, signal: new AbortController().signal }
  const revised = baseWorkflow({ description: '未批准的草稿版本' })

  const result = await executeWorkflowManage(runtime.ctx, {
    action: 'save',
    workflowId: 'wf-captain',
    workflowJson: JSON.stringify(revised),
    reason: '尝试调整',
  }, exec)

  assert.equal(result.ok, true)
  assert.equal(result.draft, true)
  assert.match(result.text, /未覆盖当前可运行版本/)
  assert.equal(runtime.started.length, 0)
  const listed = await listWorkflows(project)
  assert.equal(listed.workflows.length, 1)
  assert.equal(listed.workflows[0].description, '初始版本')
  const draft = await loadDraft(project, 'wf-captain')
  assert.equal(draft.ok, true)
  assert.equal(draft.workflow.description, '未批准的草稿版本')
})

test('approving one session only removes its own revision of a shared workflow', async t => {
  const project = await makeProject(t)
  const first = makeRuntime(USE_REVISED_LABEL)
  const second = makeRuntime(KEEP_DRAFT_LABEL)
  const submit = (runtime, id) => executeWorkflowManage(runtime.ctx, {
    action: 'save',
    workflowJson: JSON.stringify(baseWorkflow({ name: id })),
  }, { agent: makeAgent(project, { id }), signal: new AbortController().signal })
  const approve = first.ctx.userQuestions.ask
  first.ctx.userQuestions.ask = async request => {
    const kept = await submit(second, 'B')
    assert.equal(kept.draft, true)
    return approve(request)
  }
  const result = await submit(first, 'A')
  assert.equal(result.draft, false)
  assert.equal((await listWorkflows(project)).workflows[0].name, 'A')
  assert.equal((await loadDraft(project, 'wf-captain')).workflow.name, 'B')
})

test('captain tool rejects subagents, invalid drafts, and mismatched ids before asking', async (t) => {
  const project = await makeProject(t)
  assert.equal((await saveWorkflow(project, baseWorkflow())).ok, true)
  const runtime = makeRuntime(USE_REVISED_LABEL)
  const subagent = makeAgent(project, {
    session: { header: { cwd: project, origin: 'subagent', delegationDepth: 1 }, deriveMessages: () => [] },
  })
  await assert.rejects(
    executeWorkflowManage(runtime.ctx, { action: 'list' }, { agent: subagent, signal: new AbortController().signal }),
    /仅队长/,
  )

  const agent = makeAgent(project)
  const exec = { agent, signal: new AbortController().signal }
  await assert.rejects(
    executeWorkflowManage(runtime.ctx, {
      action: 'save',
      workflowId: 'wf-captain',
      workflowJson: JSON.stringify(baseWorkflow({ id: 'other-id' })),
    }, exec),
    /不一致/,
  )
  await assert.rejects(
    executeWorkflowManage(runtime.ctx, {
      action: 'save',
      workflowId: 'wf-captain',
      workflowJson: JSON.stringify(baseWorkflow({
        nodes: baseWorkflow().nodes.map(node => ({ ...node, role: 'captain' })),
      })),
    }, exec),
    /只能有一个队长/,
  )
  assert.equal(runtime.asked.length, 0)
})
