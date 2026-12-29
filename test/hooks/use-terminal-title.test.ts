import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import type {ReactElement} from 'react'
import {Box} from '../../src/components/index.ts'
import {useTerminalTitle} from '../../src/hooks/index.ts'
import {createFakeApp} from '../helpers/fake-app.ts'
import {mount} from '../helpers/components.ts'

function render(app: ReturnType<typeof createFakeApp>, node: ReactElement) {
  return mount(app.wrap(node))
}

test('useTerminalTitle nests: unmounting the inner title restores the outer, then the pre-mount title', () => {
  const app = createFakeApp()
  function Outer(): ReactElement {
    useTerminalTitle('outer')
    return createElement(Box)
  }
  function Inner(): ReactElement {
    useTerminalTitle('inner')
    return createElement(Box)
  }
  function App(props: {readonly inner: boolean}): ReactElement {
    return props.inner ? createElement(Box, null, createElement(Outer), createElement(Inner)) : createElement(Box, null, createElement(Outer))
  }
  const m = render(app, createElement(App, {inner: false}))
  assert.deepEqual(app.titleCalls, ['outer'])
  m.rerender(app.wrap(createElement(App, {inner: true})))
  // Inner mounts on top of the live outer title.
  assert.deepEqual(app.titleCalls, ['outer', 'inner'])
  // Unmounting the inner component restores 'outer', not the pre-mount title.
  m.rerender(app.wrap(createElement(App, {inner: false})))
  assert.deepEqual(app.titleCalls, ['outer', 'inner', 'outer'])
  // Unmounting the outer component restores the pre-mount title (null here).
  m.unmount()
  assert.deepEqual(app.titleCalls, ['outer', 'inner', 'outer', null])
})

test('useTerminalTitle restores a non-null pre-mount title', () => {
  const app = createFakeApp()
  function Seeder(): ReactElement {
    useTerminalTitle('initial')
    return createElement(Box)
  }
  function Titled(): ReactElement {
    useTerminalTitle('set')
    return createElement(Box)
  }
  function App(props: {readonly titled: boolean}): ReactElement {
    return createElement(Box, null, createElement(Seeder), ...(props.titled ? [createElement(Titled)] : []))
  }
  const m = render(app, createElement(App, {titled: false}))
  assert.deepEqual(app.titleCalls, ['initial'])
  m.rerender(app.wrap(createElement(App, {titled: true})))
  assert.deepEqual(app.titleCalls, ['initial', 'set'])
  m.rerender(app.wrap(createElement(App, {titled: false})))
  // Titled's restore target is the title that was active when it mounted, 'initial'.
  assert.deepEqual(app.titleCalls, ['initial', 'set', 'initial'])
  m.unmount()
  assert.deepEqual(app.titleCalls, ['initial', 'set', 'initial', null])
})
