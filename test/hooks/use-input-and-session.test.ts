import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import type {ReactElement} from 'react'
import {AppContext, Box, StdinContext, Text, type StdinContextValue} from '../../src/components/index.ts'
import {useApp, useHasSelection, useInput, useSelection, useStdin, type InputKey} from '../../src/hooks/index.ts'
import type {KeyEvent, KeyModifiers} from '../../src/input/index.ts'
import {createFakeApp} from '../helpers/fake-app.ts'
import {mount} from '../helpers/components.ts'

const NONE: KeyModifiers = {ctrl: false, shift: false, meta: false, super: false}

function keyEvent(event: Partial<KeyEvent> & {readonly name?: KeyEvent['name']}): KeyEvent {
  return {
    type: 'key',
    text: event.text ?? null,
    name: event.name ?? null,
    modifiers: event.modifiers ?? NONE,
    eventType: event.eventType ?? 1,
    sequence: event.sequence ?? event.text ?? event.name ?? '',
  }
}

function render(app: ReturnType<typeof createFakeApp>, node: ReactElement, options: {silentErrors?: boolean} = {}) {
  return mount(app.wrap(node), options)
}

/** Flush a store update triggered outside a React commit. */
function flush(m: {readonly root: {flushSync(): void}}): void {
  m.root.flushSync()
}

test('useInput receives normalized keys with the README key flags', () => {
  const app = createFakeApp()
  const seen: [string, InputKey][] = []
  function App(): ReactElement {
    useInput((input, key) => {
      seen.push([input, key])
    })
    return createElement(Box)
  }
  render(app, createElement(App))
  app.emitInput(keyEvent({text: 'a'}))
  app.emitInput(keyEvent({name: 'up', modifiers: {...NONE, ctrl: true, shift: true}}))
  app.emitInput(keyEvent({name: 'return'}))
  app.emitInput(keyEvent({name: 'space'}))
  app.emitInput(keyEvent({text: ' ', name: null}))
  assert.equal(seen.length, 5)
  assert.equal(seen[0]?.[0], 'a')
  assert.equal(seen[0]?.[1].upArrow, false)
  assert.equal(seen[0]?.[1].name, null)
  const up = seen[1]
  assert.equal(up?.[0], '')
  assert.equal(up?.[1].upArrow, true)
  assert.equal(up?.[1].ctrl, true)
  assert.equal(up?.[1].shift, true)
  assert.equal(seen[2]?.[1].return, true)
  assert.equal(seen[3]?.[1].space, true)
  assert.equal(seen[4]?.[1].space, true)
})

test('useInput ignores releases, mouse, paste and response events', () => {
  const app = createFakeApp()
  let calls = 0
  function App(): ReactElement {
    useInput(() => {
      calls += 1
    })
    return createElement(Box)
  }
  render(app, createElement(App))
  app.emitInput(keyEvent({text: 'a', eventType: 3}))
  app.emitInput(keyEvent({text: 'a', eventType: 2}))
  app.emitInput({type: 'mouse', kind: 'press', button: 'left', wheel: null, x: 0, y: 0, modifiers: NONE})
  app.emitInput({type: 'paste', text: 'pasted'})
  assert.equal(calls, 1)
})

test('useInput subscribes and holds raw mode only while active, and cleans up on unmount', () => {
  const app = createFakeApp()
  let calls = 0
  function App(props: {readonly active: boolean}): ReactElement {
    useInput(
      () => {
        calls += 1
      },
      {isActive: props.active},
    )
    return createElement(Box)
  }
  const m = render(app, createElement(App, {active: true}))
  assert.equal(app.inputSubscribers(), 1)
  assert.deepEqual(app.rawModeCalls, [true])
  app.emitInput(keyEvent({text: 'a'}))
  assert.equal(calls, 1)
  m.rerender(app.wrap(createElement(App, {active: false})))
  assert.equal(app.inputSubscribers(), 0)
  assert.deepEqual(app.rawModeCalls, [true, false])
  app.emitInput(keyEvent({text: 'b'}))
  assert.equal(calls, 1)
  m.rerender(app.wrap(createElement(App, {active: true})))
  assert.equal(app.inputSubscribers(), 1)
  assert.deepEqual(app.rawModeCalls, [true, false, true])
  m.unmount()
  assert.equal(app.inputSubscribers(), 0)
  assert.deepEqual(app.rawModeCalls, [true, false, true, false])
})

test('useInput does not request raw mode when the terminal does not support it', () => {
  const app = createFakeApp({rawModeSupported: false})
  function App(): ReactElement {
    useInput(() => undefined)
    return createElement(Box)
  }
  const m = render(app, createElement(App))
  assert.equal(app.inputSubscribers(), 1)
  assert.deepEqual(app.rawModeCalls, [])
  m.unmount()
  assert.deepEqual(app.rawModeCalls, [])
})

test('useInput uses the latest handler without resubscribing', () => {
  const app = createFakeApp()
  const seen: string[] = []
  function App(props: {readonly tag: string}): ReactElement {
    useInput(() => {
      seen.push(props.tag)
    })
    return createElement(Box)
  }
  const m = render(app, createElement(App, {tag: 'first'}))
  app.emitInput(keyEvent({text: 'a'}))
  m.rerender(app.wrap(createElement(App, {tag: 'second'})))
  app.emitInput(keyEvent({text: 'b'}))
  assert.deepEqual(seen, ['first', 'second'])
})

test('useApp returns the app context and calls exit', () => {
  const app = createFakeApp()
  function App(): ReactElement {
    const {exit} = useApp()
    exit()
    return createElement(Box)
  }
  render(app, createElement(App))
  assert.equal(app.exitCalls.length, 1)
  assert.equal(app.exitCalls[0], undefined)
})

test('useStdin exposes the raw-mode state and setter', () => {
  const app = createFakeApp({isRawModeEnabled: true})
  let seen: {isRaw: boolean; supported: boolean} | null = null
  function App(): ReactElement {
    const stdin = useStdin()
    seen = {isRaw: stdin.isRawModeEnabled, supported: stdin.isRawModeSupported}
    return createElement(Text, null, stdin.isRawModeSupported ? 'tt' : 'pipe')
  }
  const m = render(app, createElement(App))
  assert.deepEqual(seen, {isRaw: true, supported: true})
  assert.equal(m.text(), 'tt')
})

test('useApp, useStdin and useSelection require their providers', () => {
  const cases = [
    [useApp, 'glyph: useApp must be used within a glyph app'],
    [useStdin, 'glyph: useStdin must be used within a glyph app'],
    [useSelection, 'glyph: useSelection must be used within a glyph app'],
  ] as const
  for (const [hook, expected] of cases) {
    function Probe(): ReactElement {
      hook()
      return createElement(Box)
    }
    const m = mount(createElement(Probe), {silentErrors: true})
    assert.equal((m.uncaught[0] as Error).message, expected)
  }
  function ProbeHas(): ReactElement {
    useHasSelection()
    return createElement(Box)
  }
  const has = mount(createElement(ProbeHas), {silentErrors: true})
  assert.equal((has.uncaught[0] as Error).message, 'glyph: useSelection must be used within a glyph app')
})

test('useInput requires a stdin provider', () => {
  function Probe(): ReactElement {
    useInput(() => undefined)
    return createElement(Box)
  }
  const m = mount(createElement(Probe), {silentErrors: true})
  assert.equal((m.uncaught[0] as Error).message, 'glyph: useStdin must be used within a glyph app')
})

function mountWithStdin(stdin: StdinContextValue, options: {silentErrors?: boolean} = {}) {
  const app = {exit: () => undefined}
  function App(): ReactElement {
    useInput(() => undefined)
    return createElement(Box)
  }
  return mount(
    createElement(AppContext.Provider, {value: app}, createElement(StdinContext.Provider, {value: stdin}, createElement(App))),
    options,
  )
}

test('useInput releases raw mode when subscribe throws', () => {
  const rawCalls: boolean[] = []
  const stdin: StdinContextValue = {
    stdin: {isTTY: true},
    isRawModeSupported: true,
    isRawModeEnabled: false,
    setRawMode(enabled) {
      rawCalls.push(enabled)
    },
    subscribe() {
      throw new Error('subscribe failed')
    },
  }
  const m = mountWithStdin(stdin, {silentErrors: true})
  assert.deepEqual(rawCalls, [true, false])
  assert.equal((m.uncaught[0] as Error).message, 'subscribe failed')
})

test('useInput releases raw mode when unsubscribe throws during cleanup', () => {
  const rawCalls: boolean[] = []
  const stdin: StdinContextValue = {
    stdin: {isTTY: true},
    isRawModeSupported: true,
    isRawModeEnabled: false,
    setRawMode(enabled) {
      rawCalls.push(enabled)
    },
    subscribe() {
      return () => {
        throw new Error('unsubscribe failed')
      }
    },
  }
  const m = mountWithStdin(stdin)
  assert.deepEqual(rawCalls, [true])
  assert.throws(() => m.unmount(), /unsubscribe failed/)
  assert.deepEqual(rawCalls, [true, false])
})

test('useSelection and useHasSelection follow selection changes', () => {
  const app = createFakeApp()
  function App(): ReactElement {
    const selection = useSelection()
    const has = useHasSelection()
    return createElement(Text, null, `${has ? 'yes' : 'no'}:${selection.text}`)
  }
  const m = render(app, createElement(App))
  assert.equal(m.text(), 'no:')
  app.setSelection({text: 'hello', hasSelection: true, clear: () => undefined})
  flush(m)
  assert.equal(m.text(), 'yes:hello')
  app.setSelection({text: '', hasSelection: false, clear: () => undefined})
  flush(m)
  assert.equal(m.text(), 'no:')
})

test('useInput does not release raw mode when setRawMode(true) itself throws', () => {
  const rawCalls: boolean[] = []
  const stdin: StdinContextValue = {
    stdin: {isTTY: true},
    isRawModeSupported: true,
    isRawModeEnabled: false,
    setRawMode(enabled) {
      rawCalls.push(enabled)
      if (enabled) throw new Error('raw mode failed')
    },
    subscribe() {
      throw new Error('must not subscribe when raw mode was not acquired')
    },
  }
  const m = mountWithStdin(stdin, {silentErrors: true})
  // Raw mode was never acquired, so the only call is the failed acquire.
  assert.deepEqual(rawCalls, [true])
  assert.equal((m.uncaught[0] as Error).message, 'raw mode failed')
})
