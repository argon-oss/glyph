/**
 * Invariants proven here:
 * - A leaf's measure function decides its content size; the node's border box
 *   adds its padding and border. Results are floored at zero and capped by an
 *   at-most available size.
 * - The measure function receives content-box available sizes that exclude
 *   the leaf's own padding and border, `undefined` exactly in `undefined`
 *   mode, and the mode that matches the constraint the engine is resolving.
 * - A measure function is only called when an axis is not already fixed by
 *   the leaf's style or by an exact caller constraint.
 * - Measured sizes feed parents: a column grows to fit measured heights and a
 *   wrapping measure (height depends on width) is respected.
 * - A node with children cannot be given a measure function; unsetting it
 *   turns the node back into an ordinary empty leaf.
 */
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createLayoutNode, type LayoutMeasureMode} from '../../src/layout/index.ts'
import {box, quad, text} from './helpers.ts'

type Call = {
  width: number | undefined
  widthMode: LayoutMeasureMode
  height: number | undefined
  heightMode: LayoutMeasureMode
}

function recordingLeaf(
  result: (call: Call) => {width: number; height: number},
  style: Parameters<ReturnType<typeof createLayoutNode>['setStyle']>[0] = {},
): {node: ReturnType<typeof createLayoutNode>; calls: Call[]} {
  const node = createLayoutNode()
  node.setStyle(style)
  const calls: Call[] = []
  node.setMeasureFunc((width, widthMode, height, heightMode) => {
    const call = {width, widthMode, height, heightMode}
    calls.push(call)
    return result(call)
  })
  return {node, calls}
}

test('a measured leaf reports the size the measure function returns', () => {
  const leaf = text(6, 2)
  const root = box({flexDirection: 'row', width: 10, height: 5, alignItems: 'flex-start'}, [leaf])
  root.calculateLayout(10, 5)
  assert.deepEqual(quad(leaf), [0, 0, 6, 2])
  assert.deepEqual(quad(root), [0, 0, 10, 5])
})

test('measure output is floored at zero and capped by the at-most available size', () => {
  const negative = text(-3, -1)
  const overwide = createLayoutNode()
  overwide.setMeasureFunc(() => ({width: 99, height: 99}))
  const root = box({flexDirection: 'row', width: 5, height: 4, alignItems: 'flex-start'}, [negative, overwide])
  root.calculateLayout(5, 4)
  assert.deepEqual(quad(negative), [0, 0, 0, 0])
  // The second leaf is offered 5 cells of width and 4 of height and capped to them.
  assert.deepEqual(quad(overwide), [0, 0, 5, 4])
})

test('measure available sizes exclude the leaf padding and border', () => {
  const {node, calls} = recordingLeaf(
    (call) => ({width: Math.min(5, call.width ?? 5), height: 1}),
    {padding: 1, border: 1},
  )
  const root = box({width: 20, height: 8}, [node])
  root.calculateLayout(20, 8)
  // The column stretches the leaf's width to the 20-cell content box, so the
  // leaf is measured with an exact content width of 20 - 4 (its padding and
  // border); its height is offered at most 8 - 4.
  assert.deepEqual(calls[0], {width: 16, widthMode: 'exactly', height: 4, heightMode: 'at-most'})
  // A single-line column stretches the leaf to the 20-cell content width; the
  // height is content-sized: measured 1 + padding 2 + border 2 = 5.
  assert.deepEqual(quad(node), [0, 0, 20, 5])
  // A fresh leaf measured in a 10-tall column: content height 2 + 4 = 6.
  const second = recordingLeaf(() => ({width: 3, height: 2}), {padding: 1, border: 1}).node
  const column = box({width: 20, height: 10}, [second])
  column.calculateLayout(20, 10)
  assert.deepEqual(quad(second), [0, 0, 20, 6])
})

test('the measure function receives undefined sizes in undefined mode', () => {
  const {node, calls} = recordingLeaf(() => ({width: 4, height: 2}))
  const row = box({flexDirection: 'row'}, [node])
  row.calculateLayout(undefined, undefined)
  // A content-sized row offers an undefined main axis and an at-most cross
  // size only when the container has one; here neither axis is constrained.
  assert.ok(calls.length > 0)
  for (const call of calls) {
    assert.equal(call.widthMode === 'undefined', call.width === undefined)
    assert.equal(call.heightMode === 'undefined', call.height === undefined)
  }
  assert.deepEqual(quad(row), [0, 0, 4, 2])
  assert.deepEqual(quad(node), [0, 0, 4, 2])
})

test('a leaf with a definite width is measured with an exact width', () => {
  const {node, calls} = recordingLeaf(() => ({width: 2, height: 4}), {width: 7})
  const root = box({width: 20, height: 10}, [node])
  root.calculateLayout(20, 10)
  assert.deepEqual(calls[0], {width: 7, widthMode: 'exactly', height: 10, heightMode: 'at-most'})
  // The measure function reports height 4; the column keeps that content height.
  assert.deepEqual(quad(node), [0, 0, 7, 4])
})

test('a leaf with a definite height is measured with an exact height', () => {
  const {node, calls} = recordingLeaf(() => ({width: 3, height: 99}), {height: 3})
  const root = box({flexDirection: 'row', width: 20, height: 10, alignItems: 'flex-start'}, [node])
  root.calculateLayout(20, 10)
  assert.equal(calls[0]?.heightMode, 'exactly')
  assert.equal(calls[0]?.height, 3)
  assert.equal(calls[0]?.widthMode, 'at-most')
  assert.equal(calls[0]?.width, 20)
  assert.deepEqual(quad(node), [0, 0, 3, 3])
})

test('a leaf whose size is exact on both axes is not measured at all', () => {
  const {node, calls} = recordingLeaf(() => ({width: 5, height: 5}), {width: 4, height: 2})
  const root = box({width: 20, height: 10}, [node])
  root.calculateLayout(20, 10)
  assert.equal(calls.length, 0)
  assert.deepEqual(quad(node), [0, 0, 4, 2])
})

test('a column grows to fit the measured height of its leaf', () => {
  const leaf = text(5, 3)
  const root = box({width: 8}, [leaf])
  root.calculateLayout(8)
  assert.deepEqual(quad(root), [0, 0, 8, 3])
  assert.deepEqual(quad(leaf), [0, 0, 8, 3])
})

test('a width-dependent measured height is respected (text wrapping)', () => {
  const wrapping = createLayoutNode()
  wrapping.setMeasureFunc((width, widthMode) => {
    const available = widthMode === 'undefined' ? 10 : width ?? 0
    return {width: Math.min(10, available), height: Math.max(1, Math.ceil(10 / available))}
  })
  const root = box({width: 5}, [wrapping])
  root.calculateLayout(5)
  // At width 5 the content wraps to 2 lines.
  assert.deepEqual(quad(root), [0, 0, 5, 2])
  assert.deepEqual(quad(wrapping), [0, 0, 5, 2])
})

test('a measured leaf can grow and shrink like any flex item', () => {
  const a = text(4, 1, {flexGrow: 1})
  const b = text(4, 1, {flexGrow: 1})
  const root = box({flexDirection: 'row', width: 12, height: 1}, [a, b])
  root.calculateLayout(12, 1)
  // Content sizes 4 and 4 leave 4 free: each grows by 2 to 6.
  assert.deepEqual(quad(a), [0, 0, 6, 1])
  assert.deepEqual(quad(b), [6, 0, 6, 1])
})

test('a measure function cannot be set on a node with children', () => {
  const parent = box({}, [box()])
  assert.throws(() => parent.setMeasureFunc(() => ({width: 1, height: 1})), /children/)
})

test('a node with a measure function cannot receive children', () => {
  const leaf = text(2, 1)
  const child = box()
  assert.throws(() => leaf.insertChild(child, 0), /measure function/)
  assert.equal(leaf.getChildCount(), 0)
})

test('unsetMeasureFunc turns a measured leaf back into an empty node', () => {
  const leaf = text(6, 2)
  const root = box({flexDirection: 'row', width: 10, height: 3, alignItems: 'flex-start'}, [leaf])
  root.calculateLayout(10, 3)
  assert.deepEqual(quad(leaf), [0, 0, 6, 2])
  leaf.unsetMeasureFunc()
  root.calculateLayout(10, 3)
  // An empty leaf with auto width and height has no content at all.
  assert.deepEqual(quad(leaf), [0, 0, 0, 0])
})
