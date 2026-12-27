import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { saveWorkflow } from '../src/host/storage.js'
import {
  NO_WORKFLOW_LABEL,
  buildWorkflowQuestion,
  handlePreStep,
  pickWorkflowFromAnswer,
  resetHandledTurnsForTests,
  runWorkflow,
} from '../src/host/orchestrator.js'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tempRoot = path.join(projectRoot, '.tmp')

beforeEach(() => resetHandledTurnsForTests())

async function makeProject(t) {
  await fs.mkdir(tempRoot, { recursive: true })
  const dir = await fs.mkdtemp(path.join(tempRoot, 'orchestrator-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  return dir
}

function makeNode(id, name, overrides = {}) {
  return {
    id,
    name,
    role: 'worker',
    instruction: `请完成 ${name} 的职责`,
    provider: 'deepseek-official',
    model: `model-${id}`,
    reasoningEffort: 'high',
    position: { x: 0, y: 0 },
    ...overrides,
  }
}

function makeWorkflow(nodes, edges, overrides = {}) {
  return {
    version: 1,
    id: 'wf-hierarchy',
    name: '层级测试流',
    description: '测试队长、领队与普通 Agent',
    nodes,
    edges: edges.map((edge, index) => ({ id: `e${index}`, ...edge })),
    viewport: { x: 0, y: 0, zoom: 1 },
    ...overrides,
  }
}

function humanMessage(text = '请完成本次任务') {
  return {
    id: 'm1',
    role: 'user',
    source: { kind: 'user' },
    content: [{ type: 'text', text }],
  }
}

function makeAgent(project, overrides = {}) {
  return {
    id: 'main-session',
    session: {
      header: {
        cwd: project,
        createdAt: 1,
        origin: undefined,
        delegationDepth: 0,
      },
      deriveMessages: () => [],
    },
    model: {
      current: () => ({ provider: 'deepseek-official', model: 'model-a', reasoningEffort: 'medium' }),
    },
    ...overrides,
  }
}

function makeFakeRuntime({ project, behaviors, capacityLimit = 8, answer = (question) => question.options[0].label }) {
  const active = new Map()
  const started = []
  const events = []
  let maxActive = 0
  const asked = []
  let sequence = 0
  const subagents = {
    maxActiveSubagents: capacityLimit,
    getProvider(name) {
      if (name !== 'spawn') return undefined
      return { name: 'spawn', capabilities: { agentOptions: true, depthLimit: true }, continuable: true }
    },
    capacityOf() {
      return { running: active.size, limit: capacityLimit }
    },
    async startActivation(spec) {
      if (active.size >= capacityLimit) {
        throw Object.assign(new Error('subagent capacity reached'), { code: 'ACTIVATION_LIMIT_REACHED' })
      }
      const nodeName = spec.label.split(' / ').pop()
      const behavior = behaviors[nodeName] ?? { output: `${nodeName}-out` }
      const order = sequence++
      started.push({ spec, nodeName, order })
      events.push(`start:${nodeName}`)
      maxActive = Math.max(maxActive, active.size + 1)
      let finish
      const result = new Promise((resolve) => { finish = resolve })
      const entry = { finish, timer: null }
      active.set(nodeName, entry)
      const settle = () => {
        if (!active.has(nodeName)) return
        active.delete(nodeName)
        events.push(`end:${nodeName}`)
        if (behavior.reject) finish(Promise.reject(new Error(behavior.reject)))
        else {
          finish({
            output: [{ type: 'text', text: behavior.output ?? `${nodeName}-out` }],
            stopReason: behavior.stopReason ?? 'completed',
            ...(behavior.diagnostic ? { diagnostic: behavior.diagnostic } : {}),
          })
        }
      }
      if (behavior.delayMs && behavior.delayMs > 0) {
        entry.timer = setTimeout(settle, behavior.delayMs)
      } else {
        queueMicrotask(settle)
      }
      return {
        childId: `child-${nodeName}`,
        name: nodeName,
        result,
        async dispose() {
          if (!active.has(nodeName)) return
          clearTimeout(entry.timer)
          active.delete(nodeName)
          events.push(`dispose:${nodeName}`)
          finish({ output: [], stopReason: 'aborted', diagnostic: 'disposed' })
        },
      }
    },
  }
  const userQuestions = {
    async ask(request) {
      asked.push(request)
      const question = request.questions[0]
      const selected = typeof answer === 'function' ? answer(question) : answer
      return {
        answers: [{
          id: question.id,
          selected: Array.isArray(selected) ? selected : [selected],
        }],
      }
    },
  }
  const ctx = {
    subagents,
    userQuestions,
    logger: { warn() {} },
    get() { return undefined },
  }
  return { ctx, started, events, asked, get maxActive() { return maxActive } }
}

function preStepPayload(agent, overrides = {}) {
  return {
    agent,
    messages: [humanMessage()],
    step: 1,
    turn: 1,
    signal: new AbortController().signal,
    modelSelection: { provider: 'deepseek-official', model: 'model-a' },
    ...overrides,
  }
}

function hierarchicalWorkflow(overrides = {}) {
  return makeWorkflow(
    [
      makeNode('cap', '队长', { role: 'captain', instruction: '你是队长，负责综合汇报。' }),
      makeNode('leadA', 'leadA', { role: 'leader', instruction: '领队A负责分配调研任务。' }),
      makeNode('leadB', 'leadB', { role: 'leader', instruction: '领队B负责分配验证任务。' }),
      makeNode('w1', 'W1', { role: 'worker', instruction: '完成 W1。' }),
      makeNode('w2', 'W2', { role: 'worker', instruction: '完成 W2。' }),
      makeNode('w3', 'W3', { role: 'worker', instruction: '完成 W3。' }),
      makeNode('w4', 'W4', { role: 'worker', instruction: '直接向队长汇报 W4。' }),
    ],
    [
      { source: 'cap', target: 'leadA', sourcePort: 'bottom' },
      { source: 'cap', target: 'leadB', sourcePort: 'bottom' },
      { source: 'cap', target: 'w4', sourcePort: 'bottom' },
      { source: 'leadA', target: 'w1', sourcePort: 'bottom' },
      { source: 'leadA', target: 'w2', sourcePort: 'bottom' },
      { source: 'leadB', target: 'w3', sourcePort: 'bottom' },
    ],
    overrides,
  )
}

test('asks once, runs leaders and workers hierarchically, and injects the captain report', async (t) => {
  const project = await makeProject(t)
  const wf = hierarchicalWorkflow()
  assert.equal((await saveWorkflow(project, wf)).ok, true)
  const runtime = makeFakeRuntime({
    project,
    behaviors: {
      W1: { delayMs: 45, output: 'W1-out' },
      W2: { delayMs: 45, output: 'W2-out' },
      W3: { delayMs: 35, output: 'W3-out' },
      W4: { delayMs: 10, output: 'W4-out' },
      leadA: { delayMs: 50, output: 'LeadA-report' },
      leadB: { delayMs: 50, output: 'LeadB-report' },
    },
  })
  const agent = makeAgent(project)
  const original = humanMessage('请完成本次任务')
  let nextCalled = 0
  const decision = await handlePreStep(
    runtime.ctx,
    preStepPayload(agent, { messages: [original] }),
    async () => {
      nextCalled += 1
      return { kind: 'enter', messages: [original] }
    },
  )

  assert.equal(runtime.asked.length, 1)
  assert.equal(nextCalled, 1)
  assert.equal(runtime.asked[0].questions[0].options.at(-1).label, NO_WORKFLOW_LABEL)
  assert.ok(runtime.asked[0].questions[0].options.some(option => option.label === '使用：层级测试流'))
  assert.match(runtime.asked[0].questions[0].detail, /主 Agent 担任/)

  const startedNames = runtime.started.map(item => item.nodeName)
  assert.ok(!startedNames.includes('队长'), 'captain is the main Agent and must not be spawned as a subagent')
  assert.equal(runtime.started.length, 6)
  assert.ok(runtime.maxActive >= 2, 'independent branches and workers should overlap')

  const byName = Object.fromEntries(runtime.started.flatMap(item => [[item.nodeName, item.spec], [item.nodeName.toLowerCase(), item.spec]]))
  const starts = Object.fromEntries(runtime.started.flatMap(item => [[item.nodeName, runtime.events.indexOf(`start:${item.nodeName}`)], [item.nodeName.toLowerCase(), runtime.events.indexOf(`start:${item.nodeName}`)]]))
  const ends = Object.fromEntries(runtime.started.flatMap(item => [[item.nodeName, runtime.events.indexOf(`end:${item.nodeName}`)], [item.nodeName.toLowerCase(), runtime.events.indexOf(`end:${item.nodeName}`)]]))
  assert.ok(starts.w1 < ends.w2 && starts.w2 < ends.w1, 'W1 and W2 should run in parallel')
  assert.ok(starts.leadA > ends.w1 && starts.leadA > ends.w2, 'leader waits for its fixed workers')
  assert.ok(starts.leadB > ends.w3, 'leader waits for its fixed worker')
  assert.ok(starts.leadA < ends.leadB && starts.leadB < ends.leadA, 'independent leaders should overlap')

  for (const name of ['leadA', 'leadB', 'w1', 'w2', 'w3', 'w4']) {
    assert.equal(byName[name].delivery, 'caller')
    assert.equal(byName[name].cwd, project)
    assert.equal(byName[name].parent, agent)
  }
  assert.equal(byName.leadA.maxDepth, 2)
  assert.equal(byName.leadB.maxDepth, 2)
  assert.equal(byName.w1.maxDepth, undefined)
  assert.equal(byName.w4.maxDepth, undefined)
  assert.deepEqual(byName.w1.agentOptions, {
    provider: 'deepseek-official',
    model: 'model-w1',
    reasoningEffort: 'high',
  })

  const promptW1 = byName.w1.prompt[0].text
  assert.match(promptW1, /普通 Agent/)
  assert.match(promptW1, /领队A负责分配调研任务/)
  assert.match(promptW1, /完成 W1/)
  assert.match(promptW1, /请完成本次任务/)

  const promptLeadA = byName.leadA.prompt[0].text
  assert.match(promptLeadA, /W1-out/)
  assert.match(promptLeadA, /W2-out/)
  assert.match(promptLeadA, /subagent/)
  assert.match(promptLeadA, /wait_agent/)
  assert.match(promptLeadA, /临时创建普通 Agent/)
  assert.match(promptLeadA, /你是队长，负责综合汇报/)

  const promptW4 = byName.w4.prompt[0].text
  assert.match(promptW4, /队长/)
  assert.match(promptW4, /你是队长，负责综合汇报/)

  assert.equal(decision.kind, 'enter')
  assert.equal(decision.messages.length, 2)
  assert.equal(decision.messages[0], original)
  const injected = decision.messages[1]
  assert.equal(injected.role, 'user')
  assert.equal(injected.source.kind, 'visual-workflow')
  const resultText = injected.content[0].text
  assert.match(resultText, /你是可视化工作流「层级测试流」的队长/)
  assert.match(resultText, /直接面向用户生成最终回复/)
  assert.match(resultText, /队长职责/)
  assert.match(resultText, /LeadA-report/)
  assert.match(resultText, /LeadB-report/)
  assert.match(resultText, /W1-out/)
  assert.match(resultText, /W4-out/)
  assert.match(resultText, /所有分支均已完成/)
})

test('worker failure is reported to its leader while an independent leader failure is reported to the captain', async (t) => {
  const project = await makeProject(t)
  const wf = makeWorkflow(
    [
      makeNode('cap', '队长', { role: 'captain', instruction: '汇总并如实汇报。' }),
      makeNode('leadA', 'leadA', { role: 'leader', instruction: '领队A负责补救并汇报。' }),
      makeNode('leadB', 'leadB', { role: 'leader', instruction: '领队B负责验证。' }),
      makeNode('w1', 'W1', { role: 'worker', instruction: '完成 W1。' }),
      makeNode('w2', 'W2', { role: 'worker', instruction: '完成 W2。' }),
    ],
    [
      { source: 'cap', target: 'leadA' },
      { source: 'cap', target: 'leadB' },
      { source: 'leadA', target: 'w1' },
      { source: 'leadB', target: 'w2' },
    ],
    { id: 'wf-failure', name: '失败测试流' },
  )
  assert.equal((await saveWorkflow(project, wf)).ok, true)
  const runtime = makeFakeRuntime({
    project,
    behaviors: {
      W1: { delayMs: 10, output: 'W1-partial', stopReason: 'error', diagnostic: 'W1 boom' },
      W2: { delayMs: 10, output: 'W2-out' },
      leadA: { delayMs: 20, output: 'LeadA recovered and reports' },
      leadB: { delayMs: 20, output: 'LeadB-partial', stopReason: 'error', diagnostic: 'LeadB boom' },
    },
  })
  const agent = makeAgent(project)
  const original = humanMessage('请完成任务')
  const decision = await handlePreStep(
    runtime.ctx,
    preStepPayload(agent, { messages: [original] }),
    async () => ({ kind: 'enter', messages: [original] }),
  )

  const byName = Object.fromEntries(runtime.started.flatMap(item => [[item.nodeName, item.spec], [item.nodeName.toLowerCase(), item.spec]]))
  assert.ok(byName.leadA, 'leader still runs after a fixed worker fails')
  assert.match(byName.leadA.prompt[0].text, /W1 boom/)
  assert.match(byName.leadA.prompt[0].text, /W1-partial/)
  assert.ok(byName.leadB)
  assert.ok(byName.w2)

  const resultText = decision.messages.at(-1).content[0].text
  assert.match(resultText, /执行状态/)
  assert.match(resultText, /部分分支失败/)
  assert.match(resultText, /LeadA recovered and reports/)
  assert.match(resultText, /W1 boom/)
  assert.match(resultText, /LeadB boom/)
  assert.match(resultText, /LeadB-partial/)
  assert.match(resultText, /W2-out/)
  assert.match(resultText, /如实说明失败/)
})

test('choosing not to use a workflow leaves the normal turn untouched', async (t) => {
  const project = await makeProject(t)
  const wf = makeWorkflow([makeNode('cap', '队长', { role: 'captain' })], [], { id: 'wf-single', name: '单节点' })
  assert.equal((await saveWorkflow(project, wf)).ok, true)
  const runtime = makeFakeRuntime({ project, behaviors: {}, answer: NO_WORKFLOW_LABEL })
  const agent = makeAgent(project)
  const original = humanMessage('普通对话')
  let nextResult
  const decision = await handlePreStep(
    runtime.ctx,
    preStepPayload(agent, { messages: [original] }),
    async () => {
      nextResult = { kind: 'enter', messages: [original] }
      return nextResult
    },
  )
  assert.equal(runtime.asked.length, 1)
  assert.equal(runtime.started.length, 0)
  assert.equal(decision, nextResult)
})

test('subagent sessions and non-human messages never trigger a question', async (t) => {
  const project = await makeProject(t)
  const wf = makeWorkflow([makeNode('cap', '队长', { role: 'captain' })], [], { id: 'wf-skip', name: '跳过测试' })
  assert.equal((await saveWorkflow(project, wf)).ok, true)
  const runtime = makeFakeRuntime({ project, behaviors: {} })
  const agent = makeAgent(project)
  const next = async () => ({ kind: 'enter', messages: [] })

  await handlePreStep(runtime.ctx, preStepPayload(makeAgent(project, {
    session: { header: { cwd: project, origin: 'subagent', delegationDepth: 1 } },
  })), next)
  await handlePreStep(runtime.ctx, preStepPayload(agent, {
    messages: [{ id: 'c1', role: 'user', source: { kind: 'runtime-context' }, content: [{ type: 'text', text: 'ctx' }] }],
  }), next)
  assert.equal(runtime.asked.length, 0)
  assert.equal(runtime.started.length, 0)
})

test('a new human steering message on a later step triggers once and is not asked again', async (t) => {
  const project = await makeProject(t)
  const wf = makeWorkflow([makeNode('cap', '队长', { role: 'captain' })], [], { id: 'wf-steer', name: '追加消息测试' })
  assert.equal((await saveWorkflow(project, wf)).ok, true)
  const runtime = makeFakeRuntime({ project, behaviors: {}, answer: NO_WORKFLOW_LABEL })
  const agent = makeAgent(project)
  const next = async () => ({ kind: 'enter', messages: [] })
  const steering = {
    id: 'steer-1',
    role: 'user',
    source: { kind: 'user' },
    content: [{ type: 'text', text: '补充一点要求' }],
  }
  await handlePreStep(runtime.ctx, preStepPayload(agent, { step: 2, messages: [steering] }), next)
  await handlePreStep(runtime.ctx, preStepPayload(agent, { step: 2, messages: [steering] }), next)
  assert.equal(runtime.asked.length, 1)
  assert.equal(runtime.started.length, 0)
})

test('the hierarchical scheduler respects the shared subagent capacity limit', async (t) => {
  const project = await makeProject(t)
  const wf = makeWorkflow(
    [
      makeNode('cap', '队长', { role: 'captain' }),
      makeNode('a', 'A', { role: 'worker' }),
      makeNode('b', 'B', { role: 'worker' }),
      makeNode('c', 'C', { role: 'worker' }),
    ],
    [
      { source: 'cap', target: 'a' },
      { source: 'cap', target: 'b' },
      { source: 'cap', target: 'c' },
    ],
    { id: 'wf-capacity', name: '并发限制' },
  )
  const runtime = makeFakeRuntime({
    project,
    capacityLimit: 1,
    behaviors: {
      A: { delayMs: 20, output: 'A-out' },
      B: { delayMs: 20, output: 'B-out' },
      C: { delayMs: 20, output: 'C-out' },
    },
  })
  const agent = makeAgent(project)
  const execution = await runWorkflow(runtime.ctx, agent, wf, {
    project,
    taskText: '并发测试',
    signal: new AbortController().signal,
  })
  assert.equal(runtime.started.length, 3)
  assert.equal(runtime.maxActive, 1)
  assert.equal(execution.status, 'success')
  assert.equal(execution.completed.length, 3)
  assert.equal(execution.sinks.length, 3)
})

test('aborting a busy workflow disposes the active worker and rejects queued work', async t => {
  const project = await makeProject(t)
  const workflow = makeWorkflow(
    [makeNode('c', 'Captain', { role: 'captain' }), makeNode('a', 'A'), makeNode('b', 'B')],
    [{ source: 'c', target: 'a' }, { source: 'c', target: 'b' }],
  )
  const runtime = makeFakeRuntime({ project, capacityLimit: 1, behaviors: { A: { delayMs: 1000 } } })
  const controller = new AbortController()
  const execution = runWorkflow(runtime.ctx, makeAgent(project), workflow, { project, signal: controller.signal })
  await new Promise(resolve => setImmediate(resolve))
  controller.abort(new Error('cancel execution'))
  await assert.rejects(execution, /cancel execution/)
  assert.deepEqual(runtime.events, ['start:A', 'dispose:A'])
})

test('shared workers follow leader declaration order and branches follow edge order', async t => {
  const project = await makeProject(t)
  const workflow = makeWorkflow(
    [
      makeNode('c', 'Captain', { role: 'captain' }),
      makeNode('a', 'A', { role: 'leader' }),
      makeNode('b', 'B', { role: 'leader' }),
      makeNode('w', 'Worker'),
    ],
    [
      { source: 'c', target: 'b' }, { source: 'c', target: 'a' },
      { source: 'b', target: 'w' }, { source: 'a', target: 'w' },
    ],
  )
  const runtime = makeFakeRuntime({ project, behaviors: {} })
  const result = await runWorkflow(runtime.ctx, makeAgent(project), workflow, { project })
  assert.deepEqual(result.sinks, ['b', 'a'])
  assert.deepEqual(result.branches.map(branch => branch.children.map(child => child.id)), [[], ['w']])
  assert.equal(runtime.started.length, 3)
})

test('workflow option labels stay unique when a name looks like a suffixed duplicate', () => {
  const workflows = [
    { id: 'wf-a', name: '同名', nodes: [], edges: [] },
    { id: 'wf-b', name: '同名', nodes: [], edges: [] },
    { id: 'wf-c', name: '同名 (1)', nodes: [], edges: [] },
  ]
  const { labels } = buildWorkflowQuestion(workflows)
  assert.equal(new Set(labels).size, labels.length)
  for (let index = 0; index < workflows.length; index += 1) {
    const answer = { answers: [{ id: 'workflow-choice', selected: [labels[index]] }] }
    assert.equal(pickWorkflowFromAnswer(workflows, labels, answer)?.id, workflows[index].id)
  }
})

test('concurrent deliveries of the same message prompt only once', async t => {
  const project = await makeProject(t)
  assert.ok((await saveWorkflow(project, hierarchicalWorkflow())).ok)
  const runtime = makeFakeRuntime({ project, behaviors: {}, answer: NO_WORKFLOW_LABEL })
  const agent = makeAgent(project)
  const deliver = () => handlePreStep(runtime.ctx, preStepPayload(agent), async () => ({ kind: 'enter', messages: [] }))
  await Promise.all([deliver(), deliver(), deliver()])
  assert.equal(runtime.asked.length, 1)
})

test('the same message id in two sessions is asked once per session', async (t) => {
  const project = await makeProject(t)
  const wf = makeWorkflow([makeNode('cap', '队长', { role: 'captain' })], [], { id: 'wf-sessions', name: '会话去重' })
  assert.equal((await saveWorkflow(project, wf)).ok, true)
  const runtime = makeFakeRuntime({ project, behaviors: {}, answer: NO_WORKFLOW_LABEL })
  const next = async () => ({ kind: 'enter', messages: [] })
  const message = { ...humanMessage('同一消息 ID'), id: 'shared-message' }
  await handlePreStep(runtime.ctx, preStepPayload(makeAgent(project, { id: 'session-a' }), { messages: [message] }), next)
  await handlePreStep(runtime.ctx, preStepPayload(makeAgent(project, { id: 'session-a' }), { messages: [message] }), next)
  await handlePreStep(runtime.ctx, preStepPayload(makeAgent(project, { id: 'session-b' }), { messages: [message] }), next)
  assert.equal(runtime.asked.length, 2)
})

test('duplicate edges cannot run the same node twice', async (t) => {
  const project = await makeProject(t)
  const wf = makeWorkflow(
    [makeNode('cap', '队长', { role: 'captain' }), makeNode('w', 'W', { role: 'worker' })],
    [{ source: 'cap', target: 'w' }, { source: 'cap', target: 'w' }],
    { id: 'wf-dup-edges', name: '重复边' },
  )
  const runtime = makeFakeRuntime({ project, behaviors: { W: { output: 'W-out' } } })
  const execution = await runWorkflow(runtime.ctx, makeAgent(project), wf, {
    project,
    taskText: '重复边测试',
    signal: new AbortController().signal,
  })
  assert.deepEqual(runtime.started.map(item => item.nodeName), ['W'])
  assert.equal(execution.status, 'success')
  assert.equal(execution.completed.length, 1)
})

test('a worker connected to both the captain and a leader runs only once under its leader', async (t) => {
  const project = await makeProject(t)
  const wf = makeWorkflow(
    [makeNode('cap', '队长', { role: 'captain' }), makeNode('lead', 'L', { role: 'leader' }), makeNode('w', 'W', { role: 'worker' })],
    [
      { source: 'cap', target: 'lead' },
      { source: 'cap', target: 'w' },
      { source: 'lead', target: 'w' },
    ],
    { id: 'wf-multi-parent', name: '多父节点' },
  )
  const runtime = makeFakeRuntime({ project, behaviors: { W: { output: 'W-out' }, L: { output: 'L-out' } } })
  const execution = await runWorkflow(runtime.ctx, makeAgent(project), wf, {
    project,
    taskText: '多父节点测试',
    signal: new AbortController().signal,
  })
  assert.deepEqual(runtime.started.map(item => item.nodeName).sort(), ['L', 'W'])
  const leadStart = runtime.started.find(item => item.nodeName === 'L')
  assert.match(leadStart.spec.prompt[0].text, /W-out/)
  assert.equal(execution.status, 'success')
  assert.deepEqual(execution.branches.map(branch => branch.id), ['lead'])
})

test('only the live workflow leader can delegate one level and receive the activation', async t => {
  const project = await makeProject(t)
  const { ctx } = makeFakeRuntime({ project, behaviors: {} })
  const main = makeAgent(project)
  const graph = makeWorkflow(hierarchicalWorkflow().nodes.slice(0, 2), [{ source: 'cap', target: 'leadA' }])
  const listeners = new Set()
  ctx.on = (event, listener) => {
    assert.equal(event, 'agent/created')
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
  ctx.subagents.resolveMaxDepth = () => 1
  let tool, guidance, leader, temporary, receipt
  const active = new Set()
  function register(entry) {
    active.add(entry)
    return () => active.delete(entry)
  }
  const signal = new AbortController().signal
  const args = { description: '资料员', prompt: '核对资料' }
  ctx.subagents.startActivation = async spec => {
    if (spec.parent !== main) {
      temporary = spec
      return { name: 'worker' }
    }
    leader = {
      id: spec.childId,
      session: { header: { delegationDepth: 1, origin: 'subagent' } },
      ctx: {
        tools: {
          getRegistration: name => name === 'wait_agent' ? {} : {
            name, parameters: { properties: { description: {}, prompt: {} } },
          },
          register(entry) { tool = entry; return register(entry) },
        },
        systemPrompt: {
          getContextOrder: () => 1,
          context(entry) { guidance = entry; return register(entry) },
        },
      },
    }
    for (const listener of listeners) {
      listener({ agent: { id: 'other' } })
      assert.equal(active.size, 0)
      listener({ agent: leader })
    }
    await assert.rejects(tool.execute(args, { agent: main, signal }))
    receipt = await tool.execute(args, { agent: leader, signal })
    return { result: Promise.resolve({ output: [{ type: 'text', text: 'done' }], stopReason: 'completed' }) }
  }
  await runWorkflow(ctx, main, graph, { project, signal, taskText: '核对' })
  assert.deepEqual(receipt, { kind: 'activation', name: 'worker' })
  assert.equal(guidance.name, 'tool:subagent:depth')
  assert.equal(temporary.parent, leader)
  assert.equal(temporary.delivery, 'parent')
  assert.equal(temporary.maxDepth, 2)
  assert.equal(temporary.provider, 'spawn')
  assert.equal(active.size, 0)
  assert.equal(listeners.size, 0)
  await assert.rejects(tool.execute(args, { agent: leader, signal }))
})
