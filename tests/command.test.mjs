import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defaultSelectionForProject, resetCatalogCacheForTests } from '../src/host/catalog.js'
import { executeWorkflowManage } from '../src/host/captain-tool.js'
import {
  CANCEL_LABEL,
  KEEP_DRAFT_LABEL,
  RUN_GENERATED_LABEL,
  executeWorkflowCommand,
} from '../src/host/command.js'
import { listWorkflows, saveWorkflow } from '../src/host/storage.js'
import { ackUiEvents, listUiEvents, publishUiEvent, resetUiEventsForTests } from '../src/host/ui-events.js'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tempRoot = path.join(projectRoot, '.tmp')

const GENERATED_WORKFLOW = {
  version: 1,
  id: 'wf-auto-command',
  name: '自动命令流',
  description: '命令测试生成',
  nodes: [
    { id: 'captain', name: '队长', role: 'captain', instruction: '综合汇报', provider: 'mock', model: 'mock-a', reasoningEffort: 'high', position: { x: 300, y: 20 } },
    { id: 'leader', name: '调研领队', role: 'leader', instruction: '拆解任务', provider: 'mock', model: 'mock-a', reasoningEffort: 'high', position: { x: 260, y: 200 } },
    { id: 'worker', name: '资料员', role: 'worker', instruction: '收集资料', provider: 'mock', model: 'mock-a', reasoningEffort: 'high', position: { x: 260, y: 380 } },
  ],
  edges: [
    { id: 'e1', source: 'captain', target: 'leader', sourcePort: 'bottom' },
    { id: 'e2', source: 'leader', target: 'worker', sourcePort: 'bottom' },
  ],
  viewport: { x: 40, y: 40, zoom: 0.9 },
}

beforeEach(() => {
  resetCatalogCacheForTests()
  resetUiEventsForTests()
})

async function makeProject(t) {
  await fs.mkdir(tempRoot, { recursive: true })
  const dir = await fs.mkdtemp(path.join(tempRoot, 'command-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  return dir
}

function makeAgent(project, messages = []) {
  const followups = []
  const agent = {
    id: 'main-session',
    session: {
      header: { cwd: project, origin: undefined, delegationDepth: 0, createdAt: 1 },
      deriveMessages: () => messages,
    },
    model: { current: () => ({ provider: 'mock', model: 'mock-a', reasoningEffort: 'high' }) },
    followup(message) { followups.push(message) },
  }
  return { agent, followups }
}

function human(text) {
  return { id: 'human-1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] }
}

function makeRuntime({ answer, outputs = [] }) {
  const started = []
  const active = new Map()
  const asked = []
  let sequence = 0
  let streamIndex = 0
  const subagents = {
    maxActiveSubagents: 8,
    getProvider(name) {
      return name === 'spawn' ? { name: 'spawn', capabilities: { agentOptions: true, depthLimit: true } } : undefined
    },
    capacityOf() { return { running: active.size, limit: 8 } },
    async startActivation(spec) {
      const nodeName = spec.label.split(' / ').pop()
      started.push({ spec, nodeName })
      const key = `${nodeName}-${sequence++}`
      let finish
      const result = new Promise(resolve => { finish = resolve })
      active.set(key, finish)
      queueMicrotask(() => {
        active.delete(key)
        finish({ output: [{ type: 'text', text: `${nodeName}-output` }], stopReason: 'completed' })
      })
      return { childId: key, name: nodeName, result, async dispose() {} }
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
  const llm = {
    listProviders: () => [{ id: 'mock', name: 'Mock LLM' }],
    listModels: async () => [{ id: 'mock-a', name: 'Mock A' }],
    resolveModelInfo: async () => ({ reasoning: { efforts: [{ id: 'high', name: 'High' }], defaultEffort: 'high' } }),
    async *stream() {
      const text = outputs[Math.min(streamIndex, outputs.length - 1)]
      streamIndex += 1
      yield { type: 'block-end', index: 0, block: { type: 'text', text } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const ctx = {
    subagents,
    userQuestions,
    logger: { warn() {} },
    get(name) {
      if (name === 'llm') return llm
      if (name === 'agents') return { list: () => [] }
      return undefined
    },
  }
  return { ctx, started, asked }
}

async function saveCommandWorkflow(project) {
  const saved = await saveWorkflow(project, {
    version: 1,
    id: 'wf-command',
    name: '命令测试流',
    description: '已有工作流',
    nodes: [
      { id: 'cap', name: '队长', role: 'captain', instruction: '综合汇报', provider: 'mock', model: 'mock-a', reasoningEffort: 'high', position: { x: 300, y: 20 } },
      { id: 'lead', name: '调研领队', role: 'leader', instruction: '管理资料员', provider: 'mock', model: 'mock-a', reasoningEffort: 'high', position: { x: 260, y: 200 } },
      { id: 'w', name: '资料员', role: 'worker', instruction: '收集资料', provider: 'mock', model: 'mock-a', reasoningEffort: 'high', position: { x: 260, y: 380 } },
    ],
    edges: [
      { id: 'e1', source: 'cap', target: 'lead', sourcePort: 'bottom' },
      { id: 'e2', source: 'lead', target: 'w', sourcePort: 'bottom' },
    ],
    viewport: { x: 0, y: 0, zoom: 1 },
  })
  assert.equal(saved.ok, true)
}

test('/workflow lists existing workflows, runs the chosen one, and hands reports to the main Agent', async (t) => {
  const project = await makeProject(t)
  await saveCommandWorkflow(project)
  const runtime = makeRuntime({ answer: '使用：命令测试流' })
  const { agent, followups } = makeAgent(project, [human('请整理调研结论')])
  const result = await executeWorkflowCommand(runtime.ctx, {
    agent,
    rawInput: '',
    signal: new AbortController().signal,
  })

  assert.equal(result.kind, 'success')
  assert.equal(runtime.asked.length, 1)
  const options = runtime.asked[0].questions[0].options.map(option => option.label)
  assert.ok(options.includes('使用：命令测试流'))
  assert.ok(options.includes(CANCEL_LABEL))
  assert.ok(!options.includes('不使用'))
  assert.deepEqual(runtime.started.map(item => item.nodeName).sort(), ['资料员', '调研领队'].sort())
  assert.equal(followups.length, 1)
  assert.equal(followups[0].source.kind, 'visual-workflow')
  const report = followups[0].content[0].text
  assert.match(report, /你是可视化工作流「命令测试流」的队长/)
  assert.match(report, /请整理调研结论/)
  assert.match(report, /调研领队-output/)
  assert.match(report, /资料员-output/)
})

test('captain approval reruns the slash task even when a previous chat task exists', async t => {
  const project = await makeProject(t)
  await saveCommandWorkflow(project)
  const runtime = makeRuntime({ answer: question => question.options[0].label })
  const messages = [human('之前的普通任务')]
  const { agent, followups } = makeAgent(project, messages)
  const signal = new AbortController().signal
  const result = await executeWorkflowCommand(runtime.ctx, { agent, signal, rawInput: '本次命令任务' })
  assert.equal(result.kind, 'success')
  messages.push(followups[0])
  const revised = { ...GENERATED_WORKFLOW, id: 'wf-command' }
  const args = { action: 'save', workflowJson: JSON.stringify(revised) }
  await executeWorkflowManage(runtime.ctx, args, { agent, signal })
  assert.match(runtime.started.at(-1).spec.prompt[0].text, /本次命令任务/)
  assert.doesNotMatch(runtime.started.at(-1).spec.prompt[0].text, /之前的普通任务/)

  delete followups[0].source.taskText
  messages.shift()
  await executeWorkflowManage(runtime.ctx, args, { agent, signal })
  assert.equal(runtime.started.length, 6)
  assert.match(runtime.started.at(-1).spec.prompt[0].text, /本次命令任务/)
  messages.push(human('新任务'))
  await executeWorkflowManage(runtime.ctx, args, { agent, signal })
  assert.match(runtime.started.at(-1).spec.prompt[0].text, /新任务/)
})

test('/workflow cancel leaves the turn untouched', async (t) => {
  const project = await makeProject(t)
  await saveCommandWorkflow(project)
  const runtime = makeRuntime({ answer: CANCEL_LABEL })
  const { agent, followups } = makeAgent(project, [human('任务')])
  const result = await executeWorkflowCommand(runtime.ctx, {
    agent,
    rawInput: '',
    signal: new AbortController().signal,
  })
  assert.equal(result.kind, 'success')
  assert.match(result.text, /已取消/)
  assert.equal(runtime.started.length, 0)
  assert.equal(followups.length, 0)
})

test('/workflow without workflows generates, previews, asks, and runs when approved', async (t) => {
  const project = await makeProject(t)
  const runtime = makeRuntime({
    answer: question => question.id === 'workflow-generated-confirm' ? RUN_GENERATED_LABEL : null,
    outputs: [JSON.stringify(GENERATED_WORKFLOW)],
  })
  const { agent, followups } = makeAgent(project, [])
  const result = await executeWorkflowCommand(runtime.ctx, {
    agent,
    rawInput: '请帮我调研 DSH 插件机制',
    signal: new AbortController().signal,
  })

  assert.equal(result.kind, 'success')
  const listed = await listWorkflows(project)
  assert.equal(listed.workflows.length, 1)
  assert.equal(listed.workflows[0].id, 'wf-auto-command')
  assert.equal(listed.workflows[0].valid, true)
  assert.equal(runtime.asked.length, 1)
  assert.equal(runtime.asked[0].questions[0].id, 'workflow-generated-confirm')
  assert.deepEqual(runtime.asked[0].questions[0].options.map(option => option.label), [RUN_GENERATED_LABEL, KEEP_DRAFT_LABEL])
  const events = listUiEvents(0)
  assert.equal(events.length, 1)
  assert.equal(events[0].sessionId, agent.id)
  assert.equal(events[0].type, 'preview-workflow')
  assert.equal(events[0].workflowId, 'wf-auto-command')
  assert.deepEqual(runtime.started.map(item => item.nodeName).sort(), ['资料员', '调研领队'].sort())
  assert.equal(followups.length, 1)
  assert.match(followups[0].content[0].text, /请帮我调研 DSH 插件机制/)
  assert.match(followups[0].content[0].text, /资料员-output/)
})

test('concurrent automatic generation with identical IDs keeps both previews and files distinct', async t => {
  const project = await makeProject(t)
  const ready = Promise.withResolvers()
  let arrived = 0
  async function generate(name) {
    const output = JSON.stringify({ ...GENERATED_WORKFLOW, name })
    const runtime = makeRuntime({ answer: RUN_GENERATED_LABEL, outputs: [output] })
    const llm = runtime.ctx.get('llm')
    const stream = llm.stream
    llm.stream = async function* () {
      if (++arrived === 2) ready.resolve()
      await ready.promise
      yield* stream()
    }
    const { agent, followups } = makeAgent(project)
    agent.id = name
    const result = await executeWorkflowCommand(runtime.ctx, {
      agent, rawInput: name, signal: new AbortController().signal,
    })
    assert.equal(result.kind, 'success')
    return followups[0].source
  }
  const reports = await Promise.all([generate('A'), generate('B')])
  const { workflows } = await listWorkflows(project)
  assert.equal(workflows.length, 2)
  assert.equal(new Set(workflows.map(item => item.id)).size, 2)
  for (const report of reports) {
    assert.equal(workflows.find(item => item.id === report.workflowId).name, report.workflowName)
    assert.equal(listUiEvents().find(event => event.workflowId === report.workflowId).workflowName, report.workflowName)
  }
})

test('/workflow without workflows keeps the generated draft when the user declines', async (t) => {
  const project = await makeProject(t)
  const runtime = makeRuntime({
    answer: KEEP_DRAFT_LABEL,
    outputs: [JSON.stringify(GENERATED_WORKFLOW)],
  })
  const { agent, followups } = makeAgent(project, [])
  const result = await executeWorkflowCommand(runtime.ctx, {
    agent,
    rawInput: '请帮我调研 DSH 插件机制',
    signal: new AbortController().signal,
  })

  assert.equal(result.kind, 'success')
  assert.match(result.text, /已保留 workflow/)
  const listed = await listWorkflows(project)
  assert.equal(listed.workflows.length, 1)
  assert.equal(listed.workflows[0].id, 'wf-auto-command')
  assert.equal(runtime.started.length, 0)
  assert.equal(followups.length, 0)
  assert.equal(listUiEvents(0).length, 1)
})

test('/workflow without a task or workflows returns a clear error without calling the model', async (t) => {
  const project = await makeProject(t)
  const runtime = makeRuntime({ answer: RUN_GENERATED_LABEL, outputs: [] })
  const { agent } = makeAgent(project, [])
  const result = await executeWorkflowCommand(runtime.ctx, {
    agent,
    rawInput: '',
    signal: new AbortController().signal,
  })
  assert.equal(result.kind, 'error')
  assert.match(result.text, /没有可用的 workflow/)
  assert.equal(runtime.asked.length, 0)
})

test('/workflow with existing workflows but no task text errors before asking', async (t) => {
  const project = await makeProject(t)
  await saveCommandWorkflow(project)
  const runtime = makeRuntime({ answer: '使用：命令测试流' })
  const { agent, followups } = makeAgent(project, [])
  const result = await executeWorkflowCommand(runtime.ctx, {
    agent,
    rawInput: '',
    signal: new AbortController().signal,
  })
  assert.equal(result.kind, 'error')
  assert.match(result.text, /请在 \/workflow 后写明任务/)
  assert.equal(runtime.asked.length, 0)
  assert.equal(runtime.started.length, 0)
  assert.equal(followups.length, 0)
})

test('preview acknowledgements only consume events for the displayed session', () => {
  const first = publishUiEvent('preview-workflow', { sessionId: 'A' })
  const second = publishUiEvent('preview-workflow', { sessionId: 'B' })
  assert.deepEqual(listUiEvents(0, 'B'), [second])
  ackUiEvents(second.seq, 'B')
  assert.deepEqual(listUiEvents(), [first])
})

test('command, captain and child agents use the current workspace after a directory change', async t => {
  const old = await makeProject(t)
  const current = await makeProject(t)
  const { agent } = makeAgent(old)
  const { ctx, started } = makeRuntime({ answer: RUN_GENERATED_LABEL, outputs: [JSON.stringify(GENERATED_WORKFLOW)] })
  const lookup = ctx.get
  ctx.get = key => {
    if (key === 'workingDirectory') return { get: () => current }
    if (key === 'agents') return { list: () => [agent] }
    return lookup(key)
  }
  const catalog = { providers: [{ id: 'mock', models: [{ id: 'fallback', reasoningEfforts: [] }, { id: 'mock-a', reasoningEfforts: [] }] }] }
  assert.equal(defaultSelectionForProject(ctx, current, catalog).model, 'mock-a')
  assert.equal(defaultSelectionForProject(ctx, old, catalog).model, 'fallback')
  const result = await executeWorkflowCommand(ctx, { agent, rawInput: '调研', signal: new AbortController().signal })
  assert.equal(result.kind, 'success')
  assert.equal((await listWorkflows(old)).workflows.length, 0)
  assert.equal(started.length, 2)
  for (const { spec } of started) assert.equal(spec.cwd, current)
  const list = await executeWorkflowManage(ctx, { action: 'list' }, { agent })
  assert.ok(list.text.includes(GENERATED_WORKFLOW.name))
})

for (const stage of ['stream', 'temporary file']) {
  test('cancelling at ' + stage + ' prevents publication and confirmation', async t => {
    const project = await makeProject(t)
    const { agent } = makeAgent(project)
    const { ctx, asked, started } = makeRuntime({ answer: RUN_GENERATED_LABEL, outputs: [JSON.stringify(GENERATED_WORKFLOW)] })
    const controller = new AbortController()
    if (stage === 'stream') {
      const llm = ctx.get('llm')
      const stream = llm.stream
      llm.stream = async function* () {
        yield* stream()
        controller.abort()
      }
    } else {
      const write = fs.writeFile
      t.mock.method(fs, 'writeFile', async (...args) => {
        await write(...args)
        if (args[0].startsWith(project)) controller.abort()
      })
    }
    await assert.rejects(executeWorkflowCommand(ctx, { agent, rawInput: '调研', signal: controller.signal }), { name: 'AbortError' })
    assert.equal((await listWorkflows(project)).workflows.length, 0)
    assert.deepEqual([asked.length, started.length, listUiEvents().length], [0, 0, 0])
  })
}
