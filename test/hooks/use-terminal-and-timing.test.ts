import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import type {ReactElement} from 'react'
import {Box, Text, type TabStatus} from '../../src/components/index.ts'
import {
  useAnimationFrame,
  useDeclaredCursor,
  useInterval,
  useSearchHighlight,
  useTabStatus,
  useTerminalFocus,
  useTerminalTitle,
  useTerminalViewport,
} from '../../src/hooks/index.ts'
import type {Cursor} from '../../src/frame/index.ts'
import {createFakeApp} from '../helpers/fake-app.ts'
import {mount} from '../helpers/components.ts'

function render(app: ReturnType<typeof createFakeApp>, node: ReactElement, options: {silentErrors?: boolean} = {}) {
  return mount(app.wrap(node), options)
}

function flush(m: {readonly root: {flushSync(): void}}): void {
  m.root.flushSync()
}

test('useTerminalFocus reads the focus state and follows changes', () => {
  const app = createFakeApp({focus: 'focused'})
  function App(): ReactElement {
    const focus = useTerminalFocus()
    return createElement(Text, null, focus)
  }
  const m = render(app, createElement(App))
  assert.equal(m.text(), 'focused')
  assert.ok(app.focusSubscribers() > 0)
  app.setFocus('blurred')
  flush(m)
  assert.equal(m.text(), 'blurred')
  app.setFocus('focused')
  flush(m)
  assert.equal(m.text(), 'focused')
  m.unmount()
  assert.equal(app.focusSubscribers(), 0)
})

test('useTerminalTitle sets the title on change and restores the previous title on unmount', () => {
  const app = createFakeApp()
  function App(props: {readonly title: string | null}): ReactElement {
    useTerminalTitle(props.title)
    return createElement(Box)
  }
  const m = render(app, createElement(App, {title: 'first'}))
  assert.deepEqual(app.titleCalls, ['first'])
  m.rerender(app.wrap(createElement(App, {title: 'second'})))
  assert.deepEqual(app.titleCalls, ['first', 'second'])
  m.unmount()
  assert.deepEqual(app.titleCalls, ['first', 'second', null])
})

test('useTerminalTitle restores a title that existed before mount', () => {
  const app = createFakeApp()
  function First(): ReactElement {
    useTerminalTitle('outer')
    return createElement(Box)
  }
  const m = render(app, createElement(First))
  assert.deepEqual(app.titleCalls, ['outer'])
  m.rerender(app.wrap(createElement(Box)))
  assert.deepEqual(app.titleCalls, ['outer', null])
})

test('useTerminalViewport returns the size and updates on resize', () => {
  const app = createFakeApp({viewport: {width: 80, height: 24}})
  function App(): ReactElement {
    const {width, height} = useTerminalViewport()
    return createElement(Text, null, `${width}x${height}`)
  }
  const m = render(app, createElement(App))
  assert.equal(m.text(), '80x24')
  app.setViewport({width: 120, height: 40})
  flush(m)
  assert.equal(m.text(), '120x40')
})

test('useDeclaredCursor sets and updates the cursor and clears it on unmount', () => {
  const app = createFakeApp()
  function App(props: {readonly cursor: Cursor | null}): ReactElement {
    useDeclaredCursor(props.cursor)
    return createElement(Box)
  }
  const cursor: Cursor = {x: 3, y: 4, visible: true}
  const m = render(app, createElement(App, {cursor}))
  assert.deepEqual(app.cursorCalls, [cursor])
  m.rerender(app.wrap(createElement(App, {cursor: {x: 5, y: 6, visible: false}})))
  assert.deepEqual(app.cursorCalls[1], {x: 5, y: 6, visible: false})
  m.rerender(app.wrap(createElement(App, {cursor: null})))
  assert.equal(app.cursorCalls[2], null)
  m.unmount()
  assert.equal(app.cursorCalls[app.cursorCalls.length - 1], null)
})

test('useInterval fires repeatedly through the timing context and cancels on unmount or null delay', () => {
  const app = createFakeApp()
  let ticks = 0
  function App(props: {readonly delay: number | null; readonly tag: string}): ReactElement {
    useInterval(() => {
      ticks += 1
      assert.equal(props.tag, 'current')
    }, props.delay)
    return createElement(Box)
  }
  const m = render(app, createElement(App, {delay: 100, tag: 'current'}))
  assert.equal(app.clock.activeCount(), 1)
  app.clock.advance(100)
  assert.equal(ticks, 1)
  app.clock.advance(250)
  assert.equal(ticks, 2)
  // A new closure with the same delay reuses the running timer.
  m.rerender(app.wrap(createElement(App, {delay: 100, tag: 'current'})))
  assert.equal(app.clock.activeCount(), 1)
  app.clock.advance(300)
  assert.equal(ticks, 3)
  m.rerender(app.wrap(createElement(App, {delay: null, tag: 'current'})))
  assert.equal(app.clock.activeCount(), 0)
  app.clock.advance(1000)
  assert.equal(ticks, 3)
  m.rerender(app.wrap(createElement(App, {delay: 50, tag: 'current'})))
  assert.equal(app.clock.activeCount(), 1)
  m.unmount()
  assert.equal(app.clock.activeCount(), 0)
})

test('useAnimationFrame requests one frame at a time and cancels the pending frame on unmount', () => {
  const app = createFakeApp()
  const stamps: number[] = []
  function App(): ReactElement {
    useAnimationFrame((timestampMs) => {
      stamps.push(timestampMs)
    })
    return createElement(Box)
  }
  const m = render(app, createElement(App))
  assert.equal(app.clock.pendingFrames(), 1)
  app.clock.advance(16)
  assert.deepEqual(stamps, [16])
  assert.equal(app.clock.pendingFrames(), 1)
  app.clock.advance(32)
  assert.deepEqual(stamps, [16, 32])
  m.unmount()
  assert.equal(app.clock.pendingFrames(), 0)
  app.clock.advance(48)
  assert.deepEqual(stamps, [16, 32])
})

test('useTabStatus sets the status on change, distinguishes {} from null and clears on unmount', () => {
  const app = createFakeApp()
  function App(props: {readonly status: TabStatus | null}): ReactElement {
    useTabStatus(props.status)
    return createElement(Box)
  }
  const m = render(app, createElement(App, {status: {indicator: {type: 'named', name: 'blue'}, status: 'working'}}))
  assert.deepEqual(app.tabStatusCalls, [{indicator: {type: 'named', name: 'blue'}, status: 'working'}])
  m.rerender(app.wrap(createElement(App, {status: null})))
  assert.deepEqual(app.tabStatusCalls, [{indicator: {type: 'named', name: 'blue'}, status: 'working'}, null])
  // `{}` (every field unchanged) and `null` (cleared) are distinct values:
  // each transition must update the claim and publish the new value.
  m.rerender(app.wrap(createElement(App, {status: {}})))
  assert.deepEqual(app.tabStatusCalls, [{indicator: {type: 'named', name: 'blue'}, status: 'working'}, null, {}])
  m.rerender(app.wrap(createElement(App, {status: null})))
  assert.deepEqual(app.tabStatusCalls, [{indicator: {type: 'named', name: 'blue'}, status: 'working'}, null, {}, null])
  m.unmount()
  assert.deepEqual(app.tabStatusCalls, [{indicator: {type: 'named', name: 'blue'}, status: 'working'}, null, {}, null])
})

test('useSearchHighlight sets the query, returns the session match count and clears on unmount', () => {
  const app = createFakeApp()
  function App(props: {readonly query: string | null}): ReactElement {
    const match = useSearchHighlight(props.query)
    return createElement(Text, null, match === null ? 'none' : `${match.query}:${match.matchCount}`)
  }
  const m = render(app, createElement(App, {query: 'ab'}))
  assert.deepEqual(app.searchCalls, ['ab'])
  assert.equal(m.text(), 'ab:2')
  m.rerender(app.wrap(createElement(App, {query: 'abcd'})))
  assert.equal(m.text(), 'abcd:4')
  m.unmount()
  assert.deepEqual(app.searchCalls, ['ab', 'abcd', null])
})

test('terminal and timing hooks require their providers', () => {
  const cases: [() => unknown, string][] = [
    [() => useTerminalFocus(), 'glyph: useTerminal must be used within a glyph app'],
    [() => useTerminalTitle('x'), 'glyph: useTerminal must be used within a glyph app'],
    [() => useTerminalViewport(), 'glyph: useTerminal must be used within a glyph app'],
    [() => useDeclaredCursor(null), 'glyph: useTerminal must be used within a glyph app'],
    [() => useTabStatus(null), 'glyph: useTerminal must be used within a glyph app'],
    [() => useSearchHighlight(null), 'glyph: useTerminal must be used within a glyph app'],
    [() => useInterval(() => undefined, 10), 'glyph: useTiming must be used within a glyph app'],
    [() => useAnimationFrame(() => undefined), 'glyph: useTiming must be used within a glyph app'],
  ]
  for (const [hook, expected] of cases) {
    function Probe(): ReactElement {
      hook()
      return createElement(Box)
    }
    const m = mount(createElement(Probe), {silentErrors: true})
    assert.equal((m.uncaught[0] as Error).message, expected)
  }
})
