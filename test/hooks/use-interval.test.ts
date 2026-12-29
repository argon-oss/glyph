import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import type {ReactElement} from 'react'
import {Box} from '../../src/components/index.ts'
import {useInterval} from '../../src/hooks/index.ts'
import {createFakeApp} from '../helpers/fake-app.ts'
import {mount} from '../helpers/components.ts'

function render(app: ReturnType<typeof createFakeApp>, node: ReactElement) {
  return mount(app.wrap(node))
}

test('useInterval rejects a negative or non-finite delay and accepts 0 and a positive fractional delay', () => {
  const app = createFakeApp()
  function App(props: {readonly delay: number | null}): ReactElement {
    useInterval(() => undefined, props.delay)
    return createElement(Box)
  }
  for (const delay of [-1, -0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.throws(() => render(app, createElement(App, {delay})), /finite non-negative number or null/)
  }
  assert.equal(app.clock.activeCount(), 0)
  const m = render(app, createElement(App, {delay: 0}))
  assert.equal(app.clock.activeCount(), 1)
  // A positive fractional delay is valid per the timing contract (the manual
  // clock maps it to its smallest tick).
  m.rerender(app.wrap(createElement(App, {delay: 1.5})))
  assert.equal(app.clock.activeCount(), 1)
  m.unmount()
  assert.equal(app.clock.activeCount(), 0)
})
