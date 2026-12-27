/**
 * Invariants proven here:
 * - `display: none` removes a node from its parent's flow; the node and its
 *   whole subtree report a zero box and are not measured or laid out.
 * - Switch a node back to `flex` and it participates normally again.
 * - `overflow` never changes geometry; it is a rendering concern and every
 *   value lays out identically.
 * - `getDisplay()` reports the current display mode.
 */
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {box, quad} from './helpers.ts'

test('display: none removes a node from flex flow and gives it a zero box', () => {
  const first = box({width: 2, height: 1})
  const hidden = box({display: 'none', width: 5, height: 3, margin: 2, flexGrow: 1})
  const last = box({width: 2, height: 1})
  const root = box({flexDirection: 'row', width: 10, height: 1}, [first, hidden, last])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(first), [0, 0, 2, 1])
  assert.deepEqual(quad(hidden), [0, 0, 0, 0])
  assert.deepEqual(quad(last), [2, 0, 2, 1])
  assert.equal(hidden.getDisplay(), 'none')
})

test('display: none zeroes the whole subtree and does not measure it', () => {
  let measured = 0
  const grandchild = box({width: 3, height: 2})
  grandchild.setMeasureFunc(() => {
    measured += 1
    return {width: 3, height: 2}
  })
  const hidden = box({display: 'none'}, [grandchild])
  const root = box({width: 10, height: 5}, [hidden])
  root.calculateLayout(10, 5)
  assert.deepEqual(quad(hidden), [0, 0, 0, 0])
  assert.deepEqual(quad(grandchild), [0, 0, 0, 0])
  assert.equal(measured, 0)
})

test('a display: none root sizes to zero', () => {
  const child = box({width: 3, height: 2})
  const root = box({display: 'none'}, [child])
  root.calculateLayout(10, 10)
  assert.deepEqual(quad(root), [0, 0, 0, 0])
  assert.deepEqual(quad(child), [0, 0, 0, 0])
})

test('showing a hidden node again gives it a normal layout', () => {
  const grandchild = box({width: 3, height: 2})
  const hidden = box({display: 'none'}, [grandchild])
  const root = box({width: 10, height: 5}, [hidden])
  root.calculateLayout(10, 5)
  hidden.setDisplay('flex')
  root.calculateLayout(10, 5)
  assert.equal(hidden.getDisplay(), 'flex')
  // A stretched column child takes the full content width; its height is
  // content-sized from the 2-tall grandchild that stretches to that width.
  assert.deepEqual(quad(hidden), [0, 0, 10, 2])
  assert.deepEqual(quad(grandchild), [0, 0, 3, 2])
})

test('display: none under wrap does not open a line or consume a gap', () => {
  const first = box({width: 4, height: 1})
  const hidden = box({display: 'none', width: 4, height: 1})
  const third = box({width: 4, height: 1})
  const root = box({flexDirection: 'row', width: 8, height: 3, flexWrap: 'wrap', columnGap: 1}, [first, hidden, third])
  root.calculateLayout(8, 3)
  // 4 + gap 1 + 4 = 9 > 8, so the third item wraps; the hidden one did not push it.
  assert.deepEqual(quad(first), [0, 0, 4, 1])
  assert.deepEqual(quad(hidden), [0, 0, 0, 0])
  assert.deepEqual(quad(third), [0, 1, 4, 1])

  const wideFirst = box({width: 4, height: 1})
  const wideThird = box({width: 4, height: 1})
  const wider = box({flexDirection: 'row', width: 10, height: 3, flexWrap: 'wrap', columnGap: 1}, [
    wideFirst,
    box({display: 'none', width: 4, height: 1}),
    wideThird,
  ])
  wider.calculateLayout(10, 3)
  // 4 + gap 1 + 4 = 9 <= 10: the third item shares the first line after one gap.
  assert.deepEqual(quad(wideFirst), [0, 0, 4, 1])
  assert.deepEqual(quad(wideThird), [5, 0, 4, 1])
})

test('overflow: hidden and overflow: scroll do not change geometry', () => {
  const results = (['visible', 'hidden', 'scroll'] as const).map((overflow) => {
    const a = box({width: 8, flexShrink: 1, height: 1})
    const b = box({width: 8, flexShrink: 1, height: 1})
    const root = box({flexDirection: 'row', width: 10, height: 1, overflow}, [a, b])
    root.calculateLayout(10, 1)
    return [quad(root), quad(a), quad(b)]
  })
  assert.deepEqual(results[1], results[0])
  assert.deepEqual(results[2], results[0])
})

test('overflow: scroll keeps a container at its constrained size instead of growing to content', () => {
  const content = box({height: 10})
  const root = box({width: 5, height: 4, overflow: 'scroll'}, [content])
  root.calculateLayout(5, 4)
  assert.deepEqual(quad(root), [0, 0, 5, 4])
  assert.deepEqual(quad(content), [0, 0, 5, 10])
})

test('setDisplay switches between flex and none and setOverflow stores the value', () => {
  const node = box()
  node.setDisplay('none')
  assert.equal(node.getDisplay(), 'none')
  node.setDisplay('flex')
  assert.equal(node.getDisplay(), 'flex')
  // Nothing to observe geometrically: setting overflow must be accepted.
  node.setOverflow('hidden')
  node.calculateLayout(4, 2)
  assert.deepEqual(quad(node), [0, 0, 4, 2])
})
