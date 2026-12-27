import test from 'node:test'
import assert from 'node:assert/strict'

let loadedModule = null
globalThis.window = {
  __ModuleLoader__: {
    load(module) {
      loadedModule = module
    },
  },
}

await import('../src/client/client.js')

const ReactMock = {
  createElement(type, props, ...children) {
    return { type, props: props || {}, children }
  },
  useCallback(fn) {
    return fn
  },
  useEffect() {},
  useMemo(fn) {
    return fn()
  },
  useRef(value) {
    return { current: value }
  },
  useState(value) {
    return [value, () => {}]
  },
}

function registerClient(react = ReactMock) {
  assert.ok(loadedModule, 'client module should call __ModuleLoader__.load')
  assert.equal(loadedModule.id, '@local/dsh-visual-workflow')
  const plugin = loadedModule.factory((name) => {
    if (name === 'react') return react
    throw new Error(`unexpected module: ${name}`)
  })
  assert.deepEqual(plugin.inject, ['slots', 'locale', 'sidebarRightTabs', 'sidebarRight'])
  assert.equal(typeof plugin.apply, 'function')

  const registrations = []
  const dictionaries = {}
  const tabTypes = []
  const ctx = {
    locale: {
      bind(namespace) {
        return (key) => `${namespace}:${key}`
      },
      register(namespace, locale, dictionary) {
        dictionaries[`${namespace}:${locale}`] = dictionary
        return () => {}
      },
    },
    effect(factory) {
      return factory()
    },
    slots: {
      inject(slot, factory) {
        const registration = factory()
        registrations.push({ slot, registration })
        return () => {}
      },
      register(options, component) {
        return { options, component }
      },
    },
    sidebarRightTabs: {
      register(definition) {
        tabTypes.push(definition)
        return () => {}
      },
    },
    sidebarRight: {
      openTab() {},
    },
  }
  plugin.apply(ctx)
  return { registrations, dictionaries, tabTypes, sidebarRight: ctx.sidebarRight }
}

test('client module registers the sidebar entry and main canvas with complete locales', () => {
  const { registrations, dictionaries, tabTypes } = registerClient()
  const sidebar = registrations.find(item => item.slot === 'sidebar.panellist')
  const main = registrations.find(item => item.slot === 'main')
  assert.ok(sidebar)
  assert.ok(main)
  assert.equal(sidebar.registration.options.id, 'visual-workflow')
  assert.equal(sidebar.registration.options.order, 40)
  assert.equal(sidebar.registration.options.label(), 'workflow:title')
  assert.equal(main.registration.options.key, 'visual-workflow')
  assert.equal(main.registration.options.locale, 'workflow')

  const previewBody = registrations.find(item => item.slot === 'sidebar.right.pane.tab')
  assert.ok(previewBody)
  assert.equal(previewBody.registration.options.key, '@local/dsh-visual-workflow/preview')
  assert.equal(previewBody.registration.options.locale, 'workflow')
  const bridge = registrations.find(item => item.slot === 'shell.overlay')
  assert.ok(bridge)
  assert.equal(bridge.registration.options.id, 'visual-workflow-ui-bridge')
  assert.equal(tabTypes.length, 1)
  assert.equal(tabTypes[0].kind, 'visual-workflow-preview')
  assert.equal(tabTypes[0].title(), 'workflow:previewTitle')

  const icon = sidebar.registration.component({ size: 16 })
  assert.equal(typeof icon.type, 'function')
  let renderedIcon = icon
  while (typeof renderedIcon.type === 'function') renderedIcon = renderedIcon.type(renderedIcon.props)
  assert.equal(renderedIcon.type, 'svg')
  assert.equal(renderedIcon.props.width, 16)

  const zh = dictionaries['workflow:zh']
  const en = dictionaries['workflow:en']
  assert.ok(zh && en)
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  assert.equal(zh.title, 'Workflow')
  assert.equal(en.title, 'Workflow')
})

function mountEditor(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const refs = []
  let index = 0
  const { registrations } = registerClient({
    ...ReactMock,
    useRef(value) {
      const slot = index++
      if (!refs[slot]) refs[slot] = { current: value }
      return refs[slot]
    },
  })
  const page = registrations.find(item => item.slot === 'main').registration.component
  function render() {
    index = 0
    const tree = page({ useWorkspaces: () => [{ path: 'A' }, { path: 'B' }] })
    const elements = []
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit)
      if (!node?.children) return
      elements.push(node)
      visit(node.children)
    }
    visit(tree)
    return elements
  }
  render()
  const state = refs.find(ref => ref.current?.workflows).current
  state.projectPath = 'A'
  const byLabel = label => render().find(node => node.props['aria-label'] === label).props
  const byText = text => render().find(node => node.children.flat().includes(text)).props
  const switchToB = async () => {
    byLabel('project').onChange({ target: { value: 'B' } })
    await settle()
  }
  return { state, byLabel, byText, switchToB, render }
}

const settle = () => new Promise(resolve => setImmediate(resolve))

function mountArrangement(t, roles, links) {
  const { state, render, byLabel } = mountEditor(t)
  const nodes = Object.entries(roles).map(([id, role]) => ({
    id, role, name: id, instruction: 'Task', provider: 'p', model: 'm', position: { x: 5, y: 5 },
  }))
  const edges = links.map(([source, target, sourcePort = 'right'], index) => ({
    id: String(index), source, target, sourcePort,
  }))
  state.workflows = [{ id: 'wf', name: 'Team', nodes, edges }]
  state.selectedId = 'wf'
  const graph = render().find(item => item.props.canvasRef)
  graph.props.canvasRef({
    getBoundingClientRect: () => ({ width: 900, height: 600, left: 0, top: 0 }),
    parentElement: { querySelector: () => ({ getBoundingClientRect: () => ({ left: 700, bottom: 220 }) }) },
    addEventListener() {},
    removeEventListener() {},
  })
  const saves = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { workflow } = JSON.parse(options.body)
    saves.push(workflow)
    return Response.json({ workflow })
  })
  return { state, byLabel, nodes, edges, saves }
}

test('arrange respects both ports, groups shared workers once and autosaves a stable layout', async t => {
  const { state, byLabel, nodes, edges, saves } = mountArrangement(t, {
    c: 'captain', a: 'leader', b: 'leader', w: 'worker', v: 'worker', d: 'worker',
  }, [
    ['c', 'a'], ['c', 'b'], ['c', 'd', 'bottom'], ['b', 'w'], ['a', 'w', 'bottom'], ['a', 'v', 'bottom'],
  ])
  byLabel('arrange').onClick()
  const layout = state.workflows[0]
  const [c, a, b, w, v, d] = layout.nodes.map(node => node.position)
  assert.ok(a.x > c.x && b.x > c.x && d.y > c.y)
  assert.ok(w.y > a.y && w.y < b.y)
  assert.equal(w.y, v.y)
  assert.equal(a.x, (w.x + v.x) / 2)
  const { x, y, zoom } = layout.viewport
  for (const [index, node] of layout.nodes.entries()) {
    const pos = node.position
    assert.deepEqual(node, { ...nodes[index], position: pos })
    const right = x + (pos.x + 236) * zoom
    const top = y + pos.y * zoom
    assert.ok(x + pos.x * zoom >= 0 && right <= 900 && top >= 72 && top + 118 * zoom <= 600)
    assert.ok(right <= 700 || top >= 220)
    for (const other of layout.nodes.slice(index + 1)) {
      assert.ok(Math.abs(pos.x - other.position.x) >= 236 || Math.abs(pos.y - other.position.y) >= 118)
    }
  }
  byLabel('arrange').onClick()
  assert.deepEqual(state.workflows[0], layout)
  t.mock.timers.tick(500)
  await settle()
  assert.equal(saves.length, 1)
  assert.deepEqual(saves[0].edges, edges)
  assert.deepEqual(saves[0].viewport, layout.viewport)
  assert.deepEqual(saves[0].nodes.map(node => node.position), layout.nodes.map(node => node.position))
})

test('arrange fits large disconnected drafts locally and is disabled for an empty canvas', t => {
  const roles = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i, 'worker']))
  const { state, byLabel, saves } = mountArrangement(t, roles, [])
  byLabel('arrange').onClick()
  const { nodes, viewport } = state.workflows[0]
  assert.equal(new Set(nodes.map(node => node.position.y)).size, nodes.length)
  assert.ok(viewport.zoom > 0 && viewport.y + (nodes.at(-1).position.y + 118) * viewport.zoom <= 600)
  t.mock.timers.tick(500)
  assert.equal(state.saveStatus.status, 'error')
  assert.equal(saves.length, 0)
  state.workflows[0].nodes = []
  assert.equal(byLabel('arrange').disabled, true)
})

test('project switch preserves invalid and failed edits until a successful save', async t => {
  const { state, byText, switchToB } = mountEditor(t)
  const requests = []
  let fail = true
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, body: options.body && JSON.parse(options.body) })
    if (fail) throw new Error('Save failed')
    return { ok: true, text: async () => '{}' }
  })
  const workflow = byText('newWorkflow').onClick()
  workflow.name = ''
  await switchToB()
  assert.equal(state.projectPath, 'A')
  assert.equal(state.workflows[0], workflow)
  assert.equal(state.toast.tone, 'error')
  assert.equal(requests.length, 0)

  workflow.name = 'Edited'
  await switchToB()
  assert.equal(state.projectPath, 'A')
  assert.equal(state.workflows[0], workflow)
  assert.equal(state.saveStatus.message, 'Save failed')
  assert.equal(requests.length, 1)

  fail = false
  await switchToB()
  assert.equal(requests[1].body.project, 'A')
  assert.equal(requests[1].body.workflow.name, 'Edited')
  assert.equal(state.projectPath, 'B')
})

test('refresh merges edits and new workflows made while the request is pending', async t => {
  const { state, byLabel, byText } = mountEditor(t)
  const original = { id: 'id', name: 'Original', nodes: [], edges: [], valid: true }
  state.workflows = [original]
  state.selectedId = original.id
  const refresh = Promise.withResolvers()
  const saved = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.includes('/project?')) return refresh.promise
    const { workflow } = JSON.parse(options.body)
    saved.push(workflow.name)
    return Response.json({ workflow })
  })
  byLabel('refresh').onClick()
  await settle()
  byLabel('namePlaceholder').onChange({ target: { value: 'Edited' } })
  const added = byText('newWorkflow').onClick()
  refresh.resolve(Response.json({ workflows: [original, { ...original, id: 'other' }] }))
  await settle()
  assert.equal(state.selectedId, added.id)
  assert.equal(state.saveStatus.status, 'dirty')
  assert.deepEqual(state.workflows.map(item => item.name), ['Edited', 'Original', added.name])
  t.mock.timers.tick(500)
  await settle()
  assert.deepEqual(saved, ['Edited', added.name])
})

test('a late deletion from project A preserves the same ID and autosave in B', async t => {
  const { state, byLabel, byText, switchToB } = mountEditor(t)
  const workflow = { id: 'same', name: 'A', nodes: [], edges: [], valid: true, fileName: 'same.json' }
  state.workflows = [workflow]
  state.selectedId = workflow.id
  const deletion = Promise.withResolvers()
  const writes = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (options.body) writes.push(JSON.parse(options.body))
    if (url.endsWith('/delete')) return deletion.promise
    if (url.includes('/project?')) return Response.json({ workflows: [{ ...workflow, name: 'B' }] })
    return Response.json({})
  })
  const click = { stopPropagation() {} }
  byLabel('delete').onClick(click)
  byText('confirmDelete').onClick(click)
  await switchToB()
  byLabel('namePlaceholder').onChange({ target: { value: 'Edited B' } })
  deletion.resolve(Response.json({ ok: true }))
  await settle()
  t.mock.timers.tick(500)
  await settle()
  assert.equal(state.workflows[0].name, 'Edited B')
  assert.deepEqual(writes.map(item => item.project), ['A', 'B'])
  assert.equal(writes[1].workflow.name, 'Edited B')
})

test('project switches discard stale model responses before allowing node creation', async t => {
  const { state, byLabel, byText, switchToB, render } = mountEditor(t)
  const pending = []
  t.mock.method(globalThis, 'fetch', async url => {
    if (!url.includes('/models')) return { ok: true, text: async () => '{"workflows":[]}' }
    return new Promise((resolve, reject) => pending.push({ resolve, reject }))
  })
  state.models = { providers: [{ id: 'old' }], defaultSelection: { provider: 'old' }, loading: false }
  await switchToB()
  assert.equal(state.models.defaultSelection, null)
  assert.deepEqual(state.models.providers, [])
  byLabel('project').onChange({ target: { value: 'A' } })
  await settle()
  await switchToB()
  pending[0].reject(new Error('stale'))
  await settle()
  assert.equal(state.models.loading, true)
  byText('newWorkflow').onClick()
  const button = () => render().find(node => node.props.className?.includes('wf-role-btn') && node.props.key === 'captain').props
  assert.equal(button().disabled, true)
  pending[2].resolve({ ok: true, text: async () => JSON.stringify({
    providers: [{ id: 'B', models: [{ id: 'b' }] }], defaultSelection: { provider: 'B', model: 'b' },
  }) })
  pending[1].resolve({ ok: true, text: async () => '{}' })
  await settle()
  button().onClick()
  assert.equal(state.workflows[0].nodes[0].provider, 'B')
})

test('preview poll discards a reply after the sidebar switches sessions', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let effect
  const { registrations, sidebarRight } = registerClient({ ...ReactMock, useEffect(fn) { effect = fn } })
  let session = 'A'
  sidebarRight.mounted = { getSnapshot: () => session }
  const open = t.mock.method(sidebarRight, 'openTab')
  const requests = []
  t.mock.method(globalThis, 'fetch', (url, options) => new Promise(resolve => requests.push({ url, options, resolve })))
  registrations.find(item => item.slot === 'shell.overlay').registration.component()
  const dispose = effect()
  t.after(dispose)
  const reply = { ok: true, text: async () => JSON.stringify({
    events: [{ sessionId: 'A', seq: 1, type: 'preview-workflow', project: 'P', workflowId: 'W' }],
  }) }
  assert.match(requests[0].url, /sessionId=A/)
  session = 'B'
  requests[0].resolve(reply)
  await settle()
  assert.equal(open.mock.callCount(), 0)
  assert.equal(requests.length, 1)
  session = 'A'
  t.mock.timers.tick(700)
  requests[1].resolve(reply)
  await settle()
  assert.equal(open.mock.callCount(), 1)
  assert.deepEqual(JSON.parse(requests[2].options.body), { sessionId: 'A', seq: 1 })
  requests[2].resolve({ ok: true, text: async () => '{}' })
})
