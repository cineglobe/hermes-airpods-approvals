// How the built plugin starts its helper. Run with: node tests/desktop.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// Desktop's loader provides these imports; stand-ins are enough to run register().
const stubs = `
const Button = 'Button', Input = 'Input', ListRow = 'ListRow', ToggleRow = 'ToggleRow', Codicon = 'Codicon', SegmentedControl = 'SegmentedControl'
const STATUSBAR_AREAS = {}, PALETTE_AREA = 'palette'
const atom = value => ({ get: () => value, set: next => { value = next } })
const useValue = store => store.get()
const useState = value => [value, () => {}]
const jsx = (type, props) => ({ type, props }), jsxs = jsx
const pluginSettingsHref = id => id
const host = { state: { focusedSessionId: atom(null) }, request: async () => ({}), navigate() {} }
`

async function load({ writes = true } = {}) {
  const source = readFileSync(new URL('../desktop/plugin.js', import.meta.url), 'utf8').replace(/^import .*$/gm, '')
  const url = `data:text/javascript,${encodeURIComponent(`${stubs}${source}\n// ${Math.random()}`)}`
  const sockets = []
  const timers = []
  const calls = { written: [], opened: [], revealed: [] }
  let settings = null

  globalThis.window = { addEventListener() {}, dispatchEvent() {} }
  globalThis.CustomEvent = class {}
  globalThis.document = { getElementById: () => ({}) }
  globalThis.WebSocket = class {
    constructor() { sockets.push(this) }
    send() {}
    close() {}
  }

  const { default: plugin } = await import(url)
  plugin.register({
    storage: { get: (key, fallback) => (key === 'token' ? 'a'.repeat(64) : fallback), set() {} },
    files: {
      dataFolder: 'data',
      writeText: async (folder, path) => (calls.written.push(`${folder}/${path}`), { ok: writes })
    },
    os: {
      openExternal: async target => (calls.opened.push(target), true),
      revealPath: async target => (calls.revealed.push(target), true)
    },
    setTimeout: (fn, ms) => timers.push({ fn, ms }),
    setInterval() {},
    addEventListener() {},
    onEvent() {},
    onDispose() {},
    registerMany() {},
    registerSettingsPage: page => { settings = page }
  })

  const run = async ms => {
    for (const timer of timers.splice(0).filter(t => (t.ms === ms ? true : (timers.push(t), false)))) await timer.fn()
    await new Promise(resolve => setImmediate(resolve))
  }
  // The rows of the settings page, as plain objects.
  const rows = () => settings.render().type().props.children
  const helperRow = () => rows()[0].props
  const buttons = () => helperRow().action.type(helperRow().action.props).props.children.map(b => b.props)
  return { calls, sockets, run, helperRow, buttons }
}

test('starting the helper writes a file and never asks Desktop to open anything', async () => {
  const { calls, run } = await load()
  await run(1500)
  assert.deepEqual(calls.written, ['data/start'])
  assert.deepEqual(calls.opened, [])
  assert.deepEqual(calls.revealed, [])
})

test('a helper that never starts leaves Install on screen through reconnects', async () => {
  const { sockets, run, helperRow, buttons, calls } = await load()
  await run(1500)
  await run(12000)
  sockets.at(-1).onclose()
  assert.match(helperRow().description, /didn’t start/)
  const install = buttons().find(b => b.children === 'Install')
  assert.ok(install)
  await install.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.revealed.length, 1)
  assert.match(calls.revealed[0], /Install Helper\.command$/)
  assert.deepEqual(calls.opened, [])
})

test('a refused write is reported at once', async () => {
  const { run, helperRow } = await load({ writes: false })
  await run(1500)
  assert.match(helperRow().description, /didn’t start/)
})
