import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { saveWorkflow } from '../src/host/storage.js'
import {
  NO_WORKFLOW_LABEL,
  handlePreStep,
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
    id: 'wf-diamond',
    name: '菱形测试流',
    description: '测试并行',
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
      return { name: 'spawn', capabilities: { agentOptions: true }, continuable: true }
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

test('asks once and runs a diamond DAG with parallel branches and automatic prompt injection', async (t) => {
  const project = await makeProject(t)
  const wf = makeWorkflow(
    [makeNode('a', 'A'), makeNode('b', 'B'), makeNode('c', 'C'), makeNode('d', 'D')],
    [
      { source: 'a', target: 'b' },
      { source: 'a', target: 'c' },
      { source: 'b', target: 'd' },
      { source: 'c', target: 'd' },
    ],
  )
  assert.equal((await saveWorkflow(project, wf)).ok, true)
  const runtime = makeFakeRuntime({
    project,
    behaviors: {
      A: { delayMs: 5, output: 'A-out' },
      B: { delayMs: 60, output: 'B-out' },
      C: { delayMs: 60, output: 'C-out' },
      D: { delayMs: 5, output: 'D-out' },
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
  assert.ok(runtime.asked[0].questions[0].options.some(option => option.label === '使用：菱形测试流'))
  assert.equal(runtime.started.length, 4)
  assert.equal(runtime.maxActive, 2)

  const starts = Object.fromEntries(runtime.started.map(item => [item.nodeName, runtime.events.indexOf(`start:${item.nodeName}`)]))
  const ends = Object.fromEntries(runtime.started.map(item => [item.nodeName, runtime.events.indexOf(`end:${item.nodeName}`)]))
  assert.ok(starts.A < starts.B && starts.A < starts.C)
  assert.ok(starts.B < ends.C && starts.C < ends.B, 'B and C must overlap in time')
  assert.ok(starts.D > ends.B && starts.D > ends.C, 'D must wait for both B and C')

  const byName = Object.fromEntries(runtime.started.map(item => [item.nodeName, item.spec]))
  assert.equal(byName.A.delivery, 'caller')
  assert.equal(byName.A.cwd, project)
  assert.equal(byName.A.parent, agent)
  assert.deepEqual(byName.B.agentOptions, {
    provider: 'deepseek-official',
    model: 'model-b',
    reasoningEffort: 'high',
  })
  const promptA = byName.A.prompt[0].text
  assert.match(promptA, /请完成本次任务/)
  assert.match(promptA, /请完成 A 的职责/)
  const promptD = byName.D.prompt[0].text
  assert.match(promptD, /B-out/)
  assert.match(promptD, /C-out/)
  assert.match(promptD, /请完成本次任务/)

  assert.equal(decision.kind, 'enter')
  assert.equal(decision.messages.length, 2)
  assert.equal(decision.messages[0], original)
  const injected = decision.messages[1]
  assert.equal(injected.role, 'user')
  assert.equal(injected.source.kind, 'visual-workflow')
  const resultText = injected.content[0].text
  assert.match(resultText, /最终结果（末端节点）/)
  assert.match(resultText, /D-out/)
  assert.doesNotMatch(resultText, /B-out/)
})

test('a failed node blocks only its descendants while an independent branch completes', async (t) => {
  const project = await makeProject(t)
  const wf = makeWorkflow(
    [makeNode('a', 'A'), makeNode('b', 'B'), makeNode('c', 'C'), makeNode('d', 'D')],
    [
      { source: 'a', target: 'b' },
      { source: 'a', target: 'c' },
      { source: 'b', target: 'd' },
    ],
    { id: 'wf-failure', name: '失败测试流' },
  )
  assert.equal((await saveWorkflow(project, wf)).ok, true)
  const runtime = makeFakeRuntime({
    project,
    behaviors: {
      A: { delayMs: 5, output: 'A-out' },
      B: { delayMs: 20, output: 'B-partial', stopReason: 'error', diagnostic: 'B boom' },
      C: { delayMs: 50, output: 'C-out' },
      D: { output: 'D-should-not-run' },
    },
  })
  const agent = makeAgent(project)
  const original = humanMessage('请完成任务')
  const decision = await handlePreStep(
    runtime.ctx,
    preStepPayload(agent, { messages: [original] }),
    async () => ({ kind: 'enter', messages: [original] }),
  )

  const startedNames = runtime.started.map(item => item.nodeName)
  assert.ok(startedNames.includes('C'))
  assert.ok(!startedNames.includes('D'))
  assert.equal(runtime.started.length, 3)
  assert.equal(decision.kind, 'enter')
  const resultText = decision.messages.at(-1).content[0].text
  assert.match(resultText, /执行状态/)
  assert.match(resultText, /失败节点/)
  assert.match(resultText, /B boom/)
  assert.match(resultText, /B-partial/)
  assert.match(resultText, /未执行节点/)
  assert.match(resultText, /前驱节点「B」失败/)
  assert.match(resultText, /C-out/)
  assert.match(resultText, /A-out/)
  assert.doesNotMatch(resultText, /D-should-not-run/)
})

test('choosing not to use a workflow leaves the normal turn untouched', async (t) => {
  const project = await makeProject(t)
  const wf = makeWorkflow([makeNode('a', 'A')], [], { id: 'wf-single', name: '单节点' })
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
  const wf = makeWorkflow([makeNode('a', 'A')], [], { id: 'wf-skip', name: '跳过测试' })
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
  const wf = makeWorkflow([makeNode('a', 'A')], [], { id: 'wf-steer', name: '追加消息测试' })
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

test('the DAG scheduler respects the shared subagent capacity limit', async (t) => {
  const project = await makeProject(t)
  const wf = makeWorkflow(
    [makeNode('a', 'A'), makeNode('b', 'B'), makeNode('c', 'C')],
    [],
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
