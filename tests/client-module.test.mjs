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

test('client module registers the sidebar entry and main canvas with complete locales', () => {
  assert.ok(loadedModule, 'client module should call __ModuleLoader__.load')
  assert.equal(loadedModule.id, '@local/dsh-visual-workflow')
  const plugin = loadedModule.factory((name) => {
    if (name === 'react') return ReactMock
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
