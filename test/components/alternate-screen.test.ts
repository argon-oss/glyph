import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import {AlternateScreen, Box, Text} from '../../src/components/index.ts'
import {createFakeApp} from '../helpers/fake-app.ts'
import {invalid, mount} from '../helpers/components.ts'

function withApp(app: ReturnType<typeof createFakeApp>, node: ReturnType<typeof createElement>, options: {silentErrors?: boolean} = {}) {
  return mount(app.wrap(node), options)
}

test('AlternateScreen rejects unknown props before rendering', () => {
  const app = createFakeApp()
  assert.throws(
    () => withApp(app, invalid(AlternateScreen, {bogus: 1}, createElement(Text, null, 'x'))),
    /unknown prop "bogus" on <AlternateScreen>/,
  )
  assert.deepEqual(app.alternateScreenCalls, [])
})

test('AlternateScreen nests: the latest live claim owns the state and releasing it keeps the screen on', () => {
  const app = createFakeApp()
  function Screen(props: {readonly name: string}): ReturnType<typeof createElement> {
    return createElement(AlternateScreen, null, createElement(Text, null, props.name))
  }
  function App(props: {readonly inner: boolean}): ReturnType<typeof createElement> {
    return props.inner
      ? createElement(Box, null, createElement(Screen, {name: 'outer'}), createElement(Screen, {name: 'inner'}))
      : createElement(Box, null, createElement(Screen, {name: 'outer'}))
  }
  const m = withApp(app, createElement(App, {inner: true}))
  // Two claims on the same value publish it once.
  assert.deepEqual(app.alternateScreenCalls, [true])
  m.rerender(app.wrap(createElement(App, {inner: false})))
  // Releasing the inner claim hands over to the outer claim, which keeps the
  // screen on, so the session is not sent a redundant toggle.
  assert.deepEqual(app.alternateScreenCalls, [true])
  assert.equal(m.text(), 'outer')
  m.unmount()
  assert.deepEqual(app.alternateScreenCalls, [true, false])
})
