/**
 * Invariants proven here:
 * - An absolutely positioned child is laid out against the parent's padding
 *   box, which is the containing block: insets measure from the inside of the
 *   parent's border and percentages resolve against the padding box.
 * - `left`/`top` win over `right`/`bottom`; both together size the child
 *   (with `right`/`bottom` alone) when its size is auto.
 * - Absolute children take no part in flex flow but still take their static
 *   position from the parent's `justify-content` and cross alignment when an
 *   axis has no insets.
 * - Relative positioning offsets the node visually only; siblings are not
 *   affected, and `left`/`top` win over `right`/`bottom`.
 */
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {box, quad, text} from './helpers.ts'

test('absolute child with left/top is placed relative to the parent border box', () => {
  const overlay = box({position: 'absolute', left: 3, top: 2, width: 4, height: 2})
  const root = box({width: 20, height: 10}, [overlay])
  root.calculateLayout(20, 10)
  assert.deepEqual(quad(overlay), [3, 2, 4, 2])
})

test('absolute child with right/bottom pins to the parent padding box', () => {
  const overlay = box({position: 'absolute', right: 0, bottom: 0, width: 4, height: 2})
  const root = box({width: 20, height: 10}, [overlay])
  root.calculateLayout(20, 10)
  assert.deepEqual(quad(overlay), [16, 8, 4, 2])
})

test('absolute insets measure from inside the parent border and percentages use its padding box', () => {
  const overlay = box({position: 'absolute', left: '50%', top: '50%', width: 2, height: 2})
  const root = box({width: 20, height: 10, padding: 1, border: 1}, [overlay])
  root.calculateLayout(20, 10)
  // Padding box is 18x8 starting at (1, 1): 50% is (9, 4) -> (10, 5).
  assert.deepEqual(quad(overlay), [10, 5, 2, 2])
})

test('absolute child with left and right but no width stretches between them', () => {
  const overlay = box({position: 'absolute', left: 1, right: 2, top: 1, bottom: 2})
  const root = box({width: 20, height: 10}, [overlay])
  root.calculateLayout(20, 10)
  assert.deepEqual(quad(overlay), [1, 1, 17, 7])
})

test('absolute child with a definite width ignores the opposite inset', () => {
  const overlay = box({position: 'absolute', left: 2, right: 2, top: 0, bottom: 0, width: 5, height: 3})
  const root = box({width: 20, height: 10}, [overlay])
  root.calculateLayout(20, 10)
  assert.deepEqual(quad(overlay), [2, 0, 5, 3])
})

test('absolute child with only right/bottom and a definite size keeps that size', () => {
  const overlay = box({position: 'absolute', right: 1, bottom: 1, width: 6, height: 2})
  const root = box({width: 20, height: 10}, [overlay])
  root.calculateLayout(20, 10)
  assert.deepEqual(quad(overlay), [13, 7, 6, 2])
})

test('absolute child margins push it inward from its insets', () => {
  const overlay = box({position: 'absolute', left: 2, top: 1, marginLeft: 1, marginTop: 2, width: 3, height: 2})
  const root = box({width: 20, height: 10}, [overlay])
  root.calculateLayout(20, 10)
  assert.deepEqual(quad(overlay), [3, 3, 3, 2])
})

test('absolute child with an auto width is sized by its content', () => {
  const overlay = text(4, 1, {position: 'absolute', left: 3, top: 0})
  const root = box({width: 20, height: 10}, [overlay])
  root.calculateLayout(20, 10)
  assert.deepEqual(quad(overlay), [3, 0, 4, 1])
})

test('absolute child with no insets takes the static position from justify-content and align-items', () => {
  const overlay = box({position: 'absolute', width: 4, height: 2})
  const root = box(
    {flexDirection: 'row', justifyContent: 'center', alignItems: 'center', width: 20, height: 10},
    [overlay],
  )
  root.calculateLayout(20, 10)
  assert.deepEqual(quad(overlay), [8, 4, 4, 2])
})

test('absolute child with no insets follows flex-start static position in the default column', () => {
  const overlay = box({position: 'absolute', width: 4, height: 2})
  const root = box({width: 20, height: 10}, [overlay])
  root.calculateLayout(20, 10)
  assert.deepEqual(quad(overlay), [0, 0, 4, 2])
})

test('absolute child static position in a row-reverse parent starts from the right', () => {
  const overlay = box({position: 'absolute', width: 4, height: 2})
  const root = box({flexDirection: 'row-reverse', width: 20, height: 10}, [overlay])
  root.calculateLayout(20, 10)
  assert.deepEqual(quad(overlay), [16, 0, 4, 2])
})

test('absolute child static position in a column with justify-content: flex-end sits at the bottom', () => {
  const overlay = box({position: 'absolute', width: 4, height: 2})
  const root = box({flexDirection: 'column', justifyContent: 'flex-end', width: 20, height: 10}, [overlay])
  root.calculateLayout(20, 10)
  assert.deepEqual(quad(overlay), [0, 8, 4, 2])
})

test('absolute child is excluded from flex flow: siblings lay out as if it were absent', () => {
  const overlay = box({position: 'absolute', left: 0, top: 0, flexGrow: 1})
  const sibling = box({flexGrow: 1, height: 1})
  const root = box({flexDirection: 'row', width: 10, height: 1}, [overlay, sibling])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(overlay), [0, 0, 0, 0])
  assert.deepEqual(quad(sibling), [0, 0, 10, 1])
})

test('an absolute child is positioned relative to its direct parent even when that parent is not absolute', () => {
  const overlay = box({position: 'absolute', left: 1, top: 1, width: 2, height: 2})
  const parent = box({width: 10, height: 5, marginLeft: 3, paddingLeft: 1}, [overlay])
  const root = box({flexDirection: 'row', width: 20, height: 10}, [parent])
  root.calculateLayout(20, 10)
  assert.deepEqual(quad(parent), [3, 0, 10, 5])
  assert.deepEqual(quad(overlay), [1, 1, 2, 2])
})

test('relative positioning shifts the node visually without moving its sibling', () => {
  const shifted = box({width: 2, height: 1, position: 'relative', left: 2, top: 1})
  const sibling = box({width: 2, height: 1})
  const root = box({flexDirection: 'row', width: 10, height: 5}, [shifted, sibling])
  root.calculateLayout(10, 5)
  assert.deepEqual(quad(shifted), [2, 1, 2, 1])
  assert.deepEqual(quad(sibling), [2, 0, 2, 1])
})

test('relative right and bottom shift the node back and up', () => {
  const shifted = box({width: 2, height: 1, position: 'relative', right: 1, bottom: 1})
  const root = box({flexDirection: 'row', width: 10, height: 5}, [shifted])
  root.calculateLayout(10, 5)
  assert.deepEqual(quad(shifted), [-1, -1, 2, 1])
})

test('relative left wins over right when both are set', () => {
  const shifted = box({width: 2, height: 1, position: 'relative', left: 3, right: 5})
  const root = box({flexDirection: 'row', width: 10, height: 5}, [shifted])
  root.calculateLayout(10, 5)
  assert.deepEqual(quad(shifted), [3, 0, 2, 1])
})

test('relative percent offsets resolve against the parent content box', () => {
  const shifted = box({width: 2, height: 1, position: 'relative', left: '50%', top: '25%'})
  const root = box({flexDirection: 'row', width: 10, height: 8}, [shifted])
  root.calculateLayout(10, 8)
  assert.deepEqual(quad(shifted), [5, 2, 2, 1])
})

test('a relative root offset resolves against the calculateLayout size', () => {
  const root = box({width: 10, height: 5, position: 'relative', left: 1, top: 2})
  root.calculateLayout(10, 5)
  assert.deepEqual(quad(root), [1, 2, 10, 5])
})

test('setPosition, setPositionPercent and setPositionAuto place an absolute child', () => {
  const overlay = box({position: 'absolute', width: 2, height: 2})
  overlay.setPosition('left', 4)
  overlay.setPosition('top', 3)
  const root = box({width: 20, height: 10}, [overlay])
  root.calculateLayout(20, 10)
  assert.deepEqual(quad(overlay), [4, 3, 2, 2])

  overlay.setPositionPercent('left', 50)
  overlay.setPositionAuto('top')
  root.calculateLayout(20, 10)
  assert.deepEqual(quad(overlay), [10, 0, 2, 2])
})
