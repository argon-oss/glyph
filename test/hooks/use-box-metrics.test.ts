import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement, useRef} from 'react'
import type {ReactElement, RefObject} from 'react'
import {Box, Text} from '../../src/components/index.ts'
import {useBoxMetrics, type BoxMetrics} from '../../src/hooks/index.ts'
import type {DOMElement} from '../../src/dom/index.ts'
import {createFakeApp} from '../helpers/fake-app.ts'
import {mount} from '../helpers/components.ts'

function flush(m: {readonly root: {flushSync(): void}}): void {
  m.root.flushSync()
}

test('useBoxMetrics is zero before the first publish and rerenders only when metrics change', () => {
  const app = createFakeApp()
  let renders = 0
  const ref: {current: DOMElement | null} = {current: null}
  let seen: BoxMetrics | null = null
  function Probe(): ReactElement {
    renders += 1
    const metrics = useBoxMetrics(ref)
    seen = metrics
    return createElement(
      Box,
      {ref, width: 8, height: 2},
      createElement(Text, null, `${metrics.width}x${metrics.height}@${metrics.left},${metrics.top}`),
    )
  }
  const m = mount(app.wrap(createElement(Probe)))
  assert.deepEqual(seen, {width: 0, height: 0, left: 0, top: 0})
  assert.equal(m.text(), '0x0@0,0')
  assert.ok(app.metricsSubscribers() > 0)
  assert.ok(ref.current !== null)
  const element = ref.current

  const afterMount = renders
  // Publishing the same (zero) values, and null-element values, changes nothing.
  app.setMetrics(element, {width: 0, height: 0, left: 0, top: 0})
  app.setMetrics(null, {width: 9, height: 9, left: 9, top: 9})
  flush(m)
  assert.equal(renders, afterMount)
  assert.equal(m.text(), '0x0@0,0')

  app.setMetrics(element, {width: 8, height: 2, left: 3, top: 1})
  flush(m)
  assert.deepEqual(seen, {width: 8, height: 2, left: 3, top: 1})
  assert.equal(m.text(), '8x2@3,1')
  assert.ok(renders > afterMount)
  const published = seen

  // A fresh object with the same values is not a change: no rerender, same identity.
  const afterChange = renders
  app.setMetrics(element, {width: 8, height: 2, left: 3, top: 1})
  flush(m)
  assert.equal(renders, afterChange)
  assert.equal(seen, published)

  app.setMetrics(element, {width: 4, height: 5, left: 0, top: 2})
  flush(m)
  assert.deepEqual(seen, {width: 4, height: 5, left: 0, top: 2})
  assert.equal(m.text(), '4x5@0,2')

  m.unmount()
  assert.equal(app.metricsSubscribers(), 0)
})

test('useBoxMetrics with an unattached ref stays zero while another element publishes', () => {
  const app = createFakeApp()
  const detached: RefObject<DOMElement | null> = {current: null}
  let seen: BoxMetrics | null = null
  function Probe(): ReactElement {
    seen = useBoxMetrics(detached)
    return createElement(Text, null, `${seen.width}`)
  }
  const m = mount(app.wrap(createElement(Probe)))
  assert.deepEqual(seen, {width: 0, height: 0, left: 0, top: 0})
  const other = mount(app.wrap(createElement(Box, {width: 2, height: 1})))
  const element = other.find('glyph-box')
  app.setMetrics(element, {width: 7, height: 3, left: 1, top: 1})
  flush(m)
  assert.deepEqual(seen, {width: 0, height: 0, left: 0, top: 0})
  m.unmount()
  other.unmount()
})

test('useBoxMetrics requires a terminal provider', () => {
  function Probe(): ReactElement {
    const ref = useRef<DOMElement | null>(null)
    useBoxMetrics(ref)
    return createElement(Box)
  }
  const m = mount(createElement(Probe), {silentErrors: true})
  const error = m.uncaught[0]
  assert.ok(error instanceof Error)
  assert.equal(error.message, 'glyph: useTerminal must be used within a glyph app')
  m.unmount()
})
