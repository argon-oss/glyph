/**
 * `aspectRatio` (width / height) constrains the border box: it derives the one
 * axis that is neither an exact constraint nor a definite style size, clamps
 * that derived axis into the node's own min/max bounds and padding+border
 * floor, and never overrides an explicit size or content-sized axis.
 */
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createLayoutNode, type LayoutNode} from '../../src/layout/index.ts'

function box(node: LayoutNode, width?: number, height?: number): {width: number; height: number} {
  node.calculateLayout(width, height)
  return {width: node.getComputedWidth(), height: node.getComputedHeight()}
}

test('aspectRatio derives height from a definite width on an empty node', () => {
  const node = createLayoutNode()
  node.setAspectRatio(2)
  node.setWidth(10)
  assert.deepEqual(box(node), {width: 10, height: 5})
})

test('aspectRatio derives width from a definite height on an empty node', () => {
  const node = createLayoutNode()
  node.setAspectRatio(2)
  node.setHeight(6)
  assert.deepEqual(box(node), {width: 12, height: 6})
})

test('aspectRatio derives height from an exact root constraint when width is auto', () => {
  const node = createLayoutNode()
  node.setAspectRatio(2)
  assert.deepEqual(box(node, 10), {width: 10, height: 5})
})

test('aspectRatio does not override explicit sizes when both axes are definite', () => {
  const node = createLayoutNode()
  node.setAspectRatio(2)
  node.setWidth(10)
  node.setHeight(10)
  assert.deepEqual(box(node), {width: 10, height: 10})
})

test('aspectRatio has no effect when neither axis is definite; content decides', () => {
  const node = createLayoutNode()
  node.setAspectRatio(2)
  node.setMeasureFunc(() => ({width: 7, height: 3}))
  assert.deepEqual(box(node), {width: 7, height: 3})
})

test('aspectRatio clamps the derived axis by min and max bounds', () => {
  const maxed = createLayoutNode()
  maxed.setAspectRatio(2)
  maxed.setWidth(10)
  maxed.setMaxHeight(3)
  assert.deepEqual(box(maxed), {width: 10, height: 3})

  const mined = createLayoutNode()
  mined.setAspectRatio(2)
  mined.setHeight(4)
  mined.setMinWidth(20)
  assert.deepEqual(box(mined), {width: 20, height: 4})
})

test('aspectRatio floors the derived axis at padding plus border', () => {
  const node = createLayoutNode()
  node.setAspectRatio(0)
  node.setWidth(10)
  node.setPadding('vertical', 1)
  node.setBorder('vertical', 1)
  assert.deepEqual(box(node), {width: 10, height: 4})
})

test('aspectRatio applies to the border box, not the content box', () => {
  const node = createLayoutNode()
  node.setAspectRatio(2)
  node.setWidth(10)
  node.setPadding('all', 1)
  node.setBorder('all', 1)
  assert.deepEqual(box(node), {width: 10, height: 5})
})

test('aspectRatio on a leaf with a measure function derives the height instead of measuring', () => {
  const node = createLayoutNode()
  node.setAspectRatio(2)
  let called = false
  node.setMeasureFunc(() => {
    called = true
    return {width: 30, height: 30}
  })
  assert.deepEqual(box(node, 10), {width: 10, height: 5})
  assert.equal(called, false)
})

test('aspectRatio derives width from a definite height on an empty container', () => {
  const node = createLayoutNode()
  node.setAspectRatio(2)
  node.setHeight(6)
  assert.deepEqual(box(node), {width: 12, height: 6})
})

test('aspectRatio derives width from a definite height on a container with children', () => {
  const node = createLayoutNode()
  node.setAspectRatio(2)
  node.setHeight(6)
  const child = createLayoutNode()
  child.setHeight(1)
  node.insertChild(child, 0)
  assert.deepEqual(box(node), {width: 12, height: 6})
})

test('aspectRatio on a container derives height from an exact constraint on a row parent', () => {
  const parent = createLayoutNode()
  parent.setFlexDirection('row')
  parent.setWidth(30)
  const node = createLayoutNode()
  node.setAspectRatio(2)
  node.setFlexGrow(1)
  node.setFlexShrink(1)
  node.setFlexBasis(0)
  parent.insertChild(node, 0)
  assert.deepEqual(box(parent), {width: 30, height: 15})
  assert.deepEqual({width: node.getComputedWidth(), height: node.getComputedHeight()}, {width: 30, height: 15})
})

test('setAspectRatio rejects negative and non-finite values with RangeError', () => {
  const node = createLayoutNode()
  assert.throws(() => node.setAspectRatio(-1), RangeError)
  assert.throws(() => node.setAspectRatio(Number.NaN), RangeError)
  assert.throws(() => node.setAspectRatio(Number.POSITIVE_INFINITY), RangeError)
  assert.throws(() => node.setAspectRatio(Number.NEGATIVE_INFINITY), RangeError)
  node.setAspectRatio(0)
  assert.deepEqual(box(node, 5, 10), {width: 5, height: 10})
})

test('setStyle accepts aspectRatio and rejects invalid values before mutating', () => {
  const node = createLayoutNode()
  node.setStyle({aspectRatio: 2, width: 10})
  assert.deepEqual(box(node), {width: 10, height: 5})
  assert.throws(() => node.setStyle({aspectRatio: -2}), RangeError)
  assert.throws(() => node.setStyle({aspectRatio: Number.NaN}), RangeError)
  assert.throws(() => node.setStyle({aspectRatio: Number.POSITIVE_INFINITY}), RangeError)
  assert.deepEqual(box(node), {width: 10, height: 5})
})

test('aspectRatio changes take effect on the next calculateLayout', () => {
  const node = createLayoutNode()
  node.setWidth(10)
  assert.deepEqual(box(node), {width: 10, height: 0})
  node.setAspectRatio(2)
  assert.deepEqual(box(node), {width: 10, height: 5})
  node.setAspectRatio(5)
  assert.deepEqual(box(node), {width: 10, height: 2})
})
