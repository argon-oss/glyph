import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import type {ReactElement} from 'react'
import {Box} from '../../src/components/index.ts'
import {useDeclaredCursor, useSearchHighlight, useTabStatus} from '../../src/hooks/index.ts'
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
    useTabStatus({status: props.text} as never)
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
