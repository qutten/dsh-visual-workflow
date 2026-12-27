import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { buildModelCatalog, resetCatalogCacheForTests } from '../src/host/catalog.js'
import {
  generateWorkflowDraft,
  parseGeneratedJson,
  prepareGeneratedWorkflow,
} from '../src/host/generator.js'

beforeEach(() => resetCatalogCacheForTests())

test('concurrent catalog reads share a lookup only within the same LLM service', async t => {
  const first = makeLlm([])
  const second = makeLlm([])
  const lookup = t.mock.method(first, 'listModels')
  second.listModels = async () => [{ id: 'other' }]
  const [a, b, c] = await Promise.all([
    buildModelCatalog({ get: () => first }),
    buildModelCatalog({ get: () => first }),
    buildModelCatalog({ get: () => second }),
  ])
  assert.equal(lookup.mock.callCount(), 1)
  assert.equal(a, b)
  assert.equal(a.providers[0].models[0].id, 'mock-a')
  assert.equal(c.providers[0].models[0].id, 'other')
})

const VALID_WORKFLOW = {
  version: 1,
  id: 'wf-generated',
  name: '自动调研流',
  description: '由当前模型创建',
  nodes: [
    { id: 'captain', name: '队长', role: 'captain', instruction: '综合汇报', provider: 'mock', model: 'mock-a', reasoningEffort: 'high', position: { x: 300, y: 20 } },
    { id: 'leader', name: '调研领队', role: 'leader', instruction: '拆解调研任务', provider: 'mock', model: 'mock-a', reasoningEffort: 'high', position: { x: 260, y: 200 } },
    { id: 'worker', name: '资料员', role: 'worker', instruction: '收集资料', provider: 'mock', model: 'mock-a', reasoningEffort: 'high', position: { x: 260, y: 380 } },
  ],
  edges: [
    { id: 'e1', source: 'captain', target: 'leader', sourcePort: 'bottom' },
    { id: 'e2', source: 'leader', target: 'worker', sourcePort: 'bottom' },
  ],
  viewport: { x: 40, y: 40, zoom: 0.9 },
}

function makeLlm(outputs, calls) {
  let index = 0
  return {
    listProviders: () => [{ id: 'mock', name: 'Mock LLM' }],
    listModels: async () => [{ id: 'mock-a', name: 'Mock A' }],
    resolveModelInfo: async () => ({ reasoning: { efforts: [{ id: 'high', name: 'High' }], defaultEffort: 'high' } }),
    async *stream(options) {
      calls?.push(options)
      const text = outputs[Math.min(index, outputs.length - 1)]
      index += 1
      yield { type: 'block-end', index: 0, block: { type: 'text', text } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
}

function makeAgent(project) {
  return {
    id: 'main',
    session: {
      header: { cwd: project, origin: undefined, delegationDepth: 0 },
      deriveMessages: () => [
        { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '请调研 DSH 插件机制' }] },
      ],
    },
    model: { current: () => ({ provider: 'mock', model: 'mock-a', reasoningEffort: 'high' }) },
  }
}

test('parseGeneratedJson accepts fenced and prose-wrapped JSON', () => {
  assert.deepEqual(parseGeneratedJson('```json\n{"a":1}\n```'), { a: 1 })
  assert.deepEqual(parseGeneratedJson('这是结果：\n{"a":2}\n请查收'), { a: 2 })
  assert.throws(() => parseGeneratedJson('not json'), /合法 JSON/)
})

test('prepareGeneratedWorkflow fills ids, layout, and default models while validating roles', () => {
  const catalog = {
    providers: [{ id: 'mock', name: 'Mock', models: [{ id: 'mock-a', name: 'Mock A', reasoningEfforts: [{ id: 'high' }] }] }],
    defaultSelection: { provider: 'mock', model: 'mock-a', reasoningEffort: 'high' },
  }
  const prepared = prepareGeneratedWorkflow({
    name: '缺省布局',
    nodes: [
      { id: 'cap', name: '队长', role: 'captain', instruction: '汇报' },
      { id: 'lead', name: '领队', role: 'leader', instruction: '管理' },
      { id: 'w', name: '普通', role: 'worker', instruction: '执行' },
    ],
    edges: [
      { source: 'cap', target: 'lead' },
      { source: 'lead', target: 'w' },
    ],
  }, { catalog, defaultSelection: catalog.defaultSelection, taskText: '测试任务' })
  assert.equal(prepared.ok, true)
  assert.ok(prepared.workflow.id.startsWith('wf-'))
  assert.equal(prepared.workflow.nodes[0].provider, 'mock')
  assert.equal(prepared.workflow.nodes[0].reasoningEffort, 'high')
  assert.ok(Number.isFinite(prepared.workflow.nodes[2].position.y))
  assert.equal(prepared.workflow.edges[0].sourcePort, 'right')

  const bad = prepareGeneratedWorkflow({
    name: '两个队长',
    nodes: [
      { id: 'a', name: 'A', role: 'captain', instruction: 'A' },
      { id: 'b', name: 'B', role: 'captain', instruction: 'B' },
    ],
    edges: [],
  }, { catalog, defaultSelection: catalog.defaultSelection })
  assert.equal(bad.ok, false)
  assert.match(bad.errors.join('\n'), /只能有一个队长/)
})

test('generateWorkflowDraft retries after an invalid graph and uses the current conversation model', async () => {
  const calls = []
  const invalid = {
    ...VALID_WORKFLOW,
    nodes: [
      { ...VALID_WORKFLOW.nodes[0], role: 'captain' },
      { ...VALID_WORKFLOW.nodes[1], role: 'captain' },
    ],
  }
  const llm = makeLlm([JSON.stringify(invalid), JSON.stringify(VALID_WORKFLOW)], calls)
  const ctx = { get(name) { return name === 'llm' ? llm : undefined } }
  const result = await generateWorkflowDraft(ctx, makeAgent('C:/project'), {
    project: 'C:/project',
    taskText: '请调研 DSH 插件机制',
    signal: new AbortController().signal,
  })
  assert.equal(result.attempts, 2)
  assert.equal(result.workflow.id, 'wf-generated')
  assert.equal(calls.length, 2)
  assert.equal(calls[0].provider, 'mock')
  assert.equal(calls[0].model, 'mock-a')
  assert.equal(calls[0].reasoningEffort, 'high')
  assert.match(calls[1].messages[0].content[0].text, /只能有一个队长/)
})

test('catalog failures never send the conversation to an alternative model', async () => {
  const calls = []
  const llm = makeLlm([JSON.stringify(VALID_WORKFLOW)], calls)
  llm.listProviders = () => [{ id: 'current' }, { id: 'mock' }]
  llm.listModels = async provider => {
    if (provider === 'current') throw new Error('Catalog unavailable')
    return [{ id: 'mock-a' }]
  }
  const ctx = { get: key => key === 'llm' ? llm : undefined }
  const agent = makeAgent(process.cwd())
  agent.model.current = () => ({ provider: 'current', model: 'selected' })
  await assert.rejects(generateWorkflowDraft(ctx, agent, {
    project: agent.session.header.cwd,
    taskText: '当前任务',
  }), /当前对话模型不可用/)
  assert.equal(calls.length, 0)
})

test('prepareGeneratedWorkflow rejects models and thinking levels that are not in the catalog', () => {
  const catalog = {
    providers: [{ id: 'mock', name: 'Mock', models: [{ id: 'mock-a', name: 'Mock A', reasoningEfforts: [{ id: 'high' }] }] }],
    defaultSelection: { provider: 'mock', model: 'mock-a', reasoningEffort: 'high' },
  }
  const base = {
    name: '模型校验',
    nodes: [
      { id: 'cap', name: '队长', role: 'captain', instruction: '汇报', provider: 'mock', model: 'mock-a' },
      { id: 'w', name: '普通', role: 'worker', instruction: '执行', provider: 'ghost-provider', model: 'ghost-model' },
    ],
    edges: [{ source: 'cap', target: 'w' }],
  }
  const ghost = prepareGeneratedWorkflow(base, { catalog, defaultSelection: catalog.defaultSelection })
  assert.equal(ghost.ok, false)
  assert.match(ghost.errors.join('\n'), /不可用的模型供应商：ghost-provider/)

  const wrongEffort = prepareGeneratedWorkflow({
    ...base,
    nodes: base.nodes.map(node => node.id === 'w' ? { ...node, provider: 'mock', model: 'mock-a', reasoningEffort: 'ultra' } : node),
  }, { catalog, defaultSelection: catalog.defaultSelection })
  assert.equal(wrongEffort.ok, false)
  assert.match(wrongEffort.errors.join('\n'), /思考等级.*不可用：ultra/)
})

test('generateWorkflowDraft retries with the model validation error when the model invents a model id', async () => {
  const calls = []
  const ghost = {
    ...VALID_WORKFLOW,
    id: 'wf-ghost',
    nodes: VALID_WORKFLOW.nodes.map(node => node.id === 'worker' ? { ...node, provider: 'mock', model: 'mock-missing' } : node),
  }
  const llm = makeLlm([JSON.stringify(ghost), JSON.stringify(VALID_WORKFLOW)], calls)
  const ctx = { get(name) { return name === 'llm' ? llm : undefined } }
  const result = await generateWorkflowDraft(ctx, makeAgent('C:/project'), {
    project: 'C:/project',
    taskText: '请调研 DSH 插件机制',
    signal: new AbortController().signal,
  })
  assert.equal(result.attempts, 2)
  assert.equal(calls.length, 2)
  assert.match(calls[1].messages[0].content[0].text, /不可用的模型：mock\/mock-missing/)
})

test('automatic authoring retries captain-only output with both missing roles', async () => {
  const calls = []
  const solo = { ...VALID_WORKFLOW, nodes: VALID_WORKFLOW.nodes.slice(0, 1), edges: [] }
  const llm = makeLlm([JSON.stringify(solo), JSON.stringify(VALID_WORKFLOW)], calls)
  const result = await generateWorkflowDraft({ get: () => llm }, makeAgent('C:/project'), {
    project: 'C:/project', taskText: '调研',
  })
  assert.equal(result.attempts, 2)
  assert.match(calls[1].messages[0].content[0].text, /至少需要一名领队.*至少需要一名普通 Agent/s)
})
