import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import type {ReactElement} from 'react'
import {AlternateScreen, Box} from '../../src/components/index.ts'
import {useDeclaredCursor, useSearchHighlight, useTabStatus, useTerminalTitle} from '../../src/hooks/index.ts'
import {createFakeApp} from '../helpers/fake-app.ts'
import {mount} from '../helpers/components.ts'

function render(app: ReturnType<typeof createFakeApp>, node: ReactElement) {
  return mount(app.wrap(node))
}

test('useDeclaredCursor, useTabStatus and useSearchHighlight nest with stacked claims', () => {
  const app = createFakeApp()
  function Cursor(props: {readonly x: number}): ReactElement {
    useDeclaredCursor({x: props.x, y: 1, visible: true})
    return createElement(Box)
  }
  function Tab(props: {readonly text: string}): ReactElement {
    useTabStatus({status: props.text})
    return createElement(Box)
  }
  function Search(props: {readonly query: string}): ReactElement {
    useSearchHighlight(props.query)
    return createElement(Box)
  }
  function App(props: {readonly second: boolean}): ReactElement {
    return props.second
      ? createElement(
          Box,
          null,
          createElement(Cursor, {x: 1}),
          createElement(Tab, {text: 'a'}),
          createElement(Search, {query: 'q1'}),
          createElement(Cursor, {x: 2}),
          createElement(Tab, {text: 'b'}),
          createElement(Search, {query: 'q2'}),
        )
      : createElement(Box, null, createElement(Cursor, {x: 1}), createElement(Tab, {text: 'a'}), createElement(Search, {query: 'q1'}))
  }
  const m = render(app, createElement(App, {second: true}))
  assert.deepEqual(app.cursorCalls, [{x: 1, y: 1, visible: true}, {x: 2, y: 1, visible: true}])
  assert.deepEqual(app.tabStatusCalls, [{status: 'a'}, {status: 'b'}])
  assert.deepEqual(app.searchCalls, ['q1', 'q2'])
  m.rerender(app.wrap(createElement(App, {second: false})))
  // Releasing the second owner restores the first owner's value, not null.
  assert.deepEqual(app.cursorCalls, [{x: 1, y: 1, visible: true}, {x: 2, y: 1, visible: true}, {x: 1, y: 1, visible: true}])
  assert.deepEqual(app.tabStatusCalls, [{status: 'a'}, {status: 'b'}, {status: 'a'}])
  assert.deepEqual(app.searchCalls, ['q1', 'q2', 'q1'])
  m.unmount()
  assert.equal(app.cursorCalls[app.cursorCalls.length - 1], null)
  assert.equal(app.tabStatusCalls[app.tabStatusCalls.length - 1], null)
  assert.equal(app.searchCalls[app.searchCalls.length - 1], null)
})

test('a mounted descendant title claim overrides its ancestor, and unmount restores it', () => {
  const app = createFakeApp()
  function Inner(): ReactElement {
    useTerminalTitle('inner')
    return createElement(Box)
  }
  function Outer(props: {readonly t: string; readonly show: boolean}): ReactElement {
    useTerminalTitle(props.t)
    return createElement(Box, null, props.show ? createElement(Inner) : null)
  }
  // Simultaneous mount: React runs the child effect before the parent effect,
  // but the parent rendered first, so the child owns the visible title.
  const m = render(app, createElement(Outer, {t: 'outer', show: true}))
  assert.equal(app.titleCalls[app.titleCalls.length - 1], 'inner')
  // Updating the hidden ancestor's title does not overwrite the visible child.
  const before = app.titleCalls.length
  m.rerender(app.wrap(createElement(Outer, {t: 'outer2', show: true})))
  assert.equal(app.titleCalls.length, before)
  assert.equal(app.titleCalls[app.titleCalls.length - 1], 'inner')
  // Unmounting the child restores the parent's latest value ('outer2').
  m.rerender(app.wrap(createElement(Outer, {t: 'outer2', show: false})))
  assert.equal(app.titleCalls[app.titleCalls.length - 1], 'outer2')
  // Unmounting the parent restores the pre-mount title (null).
  m.unmount()
  assert.equal(app.titleCalls[app.titleCalls.length - 1], null)
})

test('a later sibling overrides an earlier sibling regardless of effect order, and restores it', () => {
  const app = createFakeApp()
  function Titled(props: {readonly t: string}): ReactElement {
    useTerminalTitle(props.t)
    return createElement(Box)
  }
  function App(props: {readonly second: boolean}): ReactElement {
    return createElement(Box, null, createElement(Titled, {t: 'first'}), props.second ? createElement(Titled, {t: 'second'}) : null)
  }
  const m = render(app, createElement(App, {second: true}))
  assert.equal(app.titleCalls[app.titleCalls.length - 1], 'second')
  m.rerender(app.wrap(createElement(App, {second: false})))
  assert.equal(app.titleCalls[app.titleCalls.length - 1], 'first')
  m.unmount()
  assert.equal(app.titleCalls[app.titleCalls.length - 1], null)
})

test('a descendant cursor claim overrides its ancestor and AlternateScreen nests by tree position', () => {
  const app = createFakeApp()
  function Inner(): ReactElement {
    useDeclaredCursor({x: 9, y: 9, visible: true})
    return createElement(AlternateScreen, null, createElement(Box))
  }
  function Outer(): ReactElement {
    useDeclaredCursor({x: 1, y: 1, visible: true})
    return createElement(AlternateScreen, null, createElement(Box, null, createElement(Inner)))
  }
  const m = render(app, createElement(Outer))
  assert.deepEqual(app.cursorCalls[app.cursorCalls.length - 1], {x: 9, y: 9, visible: true})
  const lastAlt = app.alternateScreenCalls[app.alternateScreenCalls.length - 1]
  assert.equal(lastAlt, true)
  // Unmounting the whole tree restores the base values once.
  m.unmount()
  assert.equal(app.cursorCalls[app.cursorCalls.length - 1], null)
  assert.equal(app.alternateScreenCalls[app.alternateScreenCalls.length - 1], false)
})
