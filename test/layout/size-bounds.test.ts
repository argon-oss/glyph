/**
 * Invariants proven here:
 * - Width/height accept cells, percentages of the parent content box, and
 *   `auto` (content or stretch). Percentages of an indefinite parent size
 *   behave as auto.
 * - Min/max bounds clamp every size; a minimum wins over a maximum; the
 *   border box never shrinks below padding + border.
 * - Min/max also bound flexed sizes, content sizes and stretched sizes.
 */
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {box, quad} from './helpers.ts'

test('width and height in cells fix the border box', () => {
  const kid = box({width: 7, height: 2})
  const root = box({width: 20, height: 5}, [kid])
  root.calculateLayout(20, 5)
  assert.deepEqual(quad(kid), [0, 0, 7, 2])
})

test('width: 50% resolves against the parent content box', () => {
  const kid = box({width: '50%', height: 1})
  const root = box({width: 20, height: 1}, [kid])
  root.calculateLayout(20, 1)
  assert.deepEqual(quad(kid), [0, 0, 10, 1])
})

test('height: 50% resolves against a definite parent height', () => {
  const kid = box({width: 4, height: '50%'})
  const root = box({flexDirection: 'row', width: 4, height: 10}, [kid])
  root.calculateLayout(4, 10)
  assert.deepEqual(quad(kid), [0, 0, 4, 5])
})

test('percentage sizes resolve against the parent content box, not its border box', () => {
  const kid = box({width: '50%', height: 1})
  const root = box({width: 20, height: 5, padding: 2, border: 1}, [kid])
  root.calculateLayout(20, 5)
  // Content width is 20 - 2*(2 + 1) = 14; 50% is 7; content starts at 3.
  assert.deepEqual(quad(kid), [3, 3, 7, 1])
})

test('a percentage height in an auto-height parent behaves as auto', () => {
  const kid = box({width: 3, height: '50%'})
  const root = box({flexDirection: 'row'}, [kid])
  root.calculateLayout(20, undefined)
  // Parent height is indefinite, so the percentage behaves as auto (content 0).
  assert.deepEqual(quad(root), [0, 0, 20, 0])
  assert.deepEqual(quad(kid), [0, 0, 3, 0])
})

test('a percentage width in an auto-width row behaves as auto', () => {
  const kid = box({width: '50%', height: 1, flexShrink: 0})
  const root = box({flexDirection: 'row'}, [kid])
  root.calculateLayout(undefined, 1)
  assert.deepEqual(quad(root), [0, 0, 0, 1])
})

test('setWidthPercent and setWidthAuto round-trip through the style', () => {
  const kid = box({height: 1})
  kid.setWidthPercent(25)
  const root = box({width: 12, height: 1}, [kid])
  root.calculateLayout(12, 1)
  assert.deepEqual(quad(kid), [0, 0, 3, 1])

  const auto = box({height: 1})
  auto.setWidth(7)
  auto.setWidthAuto()
  const row = box({flexDirection: 'row', width: 12, height: 1}, [auto])
  row.calculateLayout(12, 1)
  // An auto-width item in a row is sized by its content (empty: zero).
  assert.deepEqual(quad(auto), [0, 0, 0, 1])
})

test('minWidth raises a smaller width to the minimum', () => {
  const kid = box({width: 3, minWidth: 5, height: 1})
  const root = box({width: 10, height: 1}, [kid])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(kid), [0, 0, 5, 1])
})

test('maxWidth caps a larger width at the maximum', () => {
  const kid = box({width: 9, maxWidth: 4, height: 1})
  const root = box({width: 10, height: 1}, [kid])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(kid), [0, 0, 4, 1])
})

test('minWidth wins over maxWidth when they conflict', () => {
  const kid = box({width: 3, minWidth: 6, maxWidth: 4, height: 1})
  const root = box({width: 10, height: 1}, [kid])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(kid), [0, 0, 6, 1])
})

test('minHeight and maxHeight clamp the height', () => {
  const low = box({height: 1, minHeight: 3, width: 2})
  const high = box({height: 6, maxHeight: 2, width: 2})
  const root = box({flexDirection: 'row', width: 4, height: 8}, [low, high])
  root.calculateLayout(4, 8)
  assert.deepEqual(quad(low), [0, 0, 2, 3])
  assert.deepEqual(quad(high), [2, 0, 2, 2])
})

test('a percentage minWidth resolves against the parent content box', () => {
  const kid = box({height: 1, minWidth: '40%'})
  const root = box({flexDirection: 'row', width: 10, height: 1}, [kid])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(kid), [0, 0, 4, 1])
})

test('a percentage maxHeight resolves against a definite parent height', () => {
  const kid = box({height: 8, maxHeight: '25%', width: 2})
  const root = box({width: 4, height: 12}, [kid])
  root.calculateLayout(4, 12)
  assert.deepEqual(quad(kid), [0, 0, 2, 3])
})

test('a stretched child respects its maxWidth instead of filling the line', () => {
  const kid = box({height: 1, maxWidth: 6})
  const root = box({width: 20, height: 1}, [kid])
  root.calculateLayout(20, 1)
  assert.deepEqual(quad(kid), [0, 0, 6, 1])
})

test('a stretched child respects its minWidth and overflows its parent', () => {
  const kid = box({height: 1, minWidth: 15})
  const root = box({width: 10, height: 1}, [kid])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(kid), [0, 0, 15, 1])
})

test('a growing child is capped by maxWidth and the remaining space goes to its sibling', () => {
  const a = box({flexGrow: 1, maxWidth: 2, height: 1})
  const b = box({flexGrow: 1, height: 1})
  const root = box({flexDirection: 'row', width: 10, height: 1}, [a, b])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(a), [0, 0, 2, 1])
  assert.deepEqual(quad(b), [2, 0, 8, 1])
})

test('a shrinking child is floored by minWidth and the deficit moves to its sibling', () => {
  const a = box({width: 10, flexShrink: 1, minWidth: 8, height: 1})
  const b = box({width: 10, flexShrink: 1, height: 1})
  const root = box({flexDirection: 'row', width: 12, height: 1}, [a, b])
  root.calculateLayout(12, 1)
  assert.deepEqual(quad(a), [0, 0, 8, 1])
  assert.deepEqual(quad(b), [8, 0, 4, 1])
})

test('the border box is never smaller than padding plus border even with maxWidth 0', () => {
  const kid = box({maxWidth: 0, paddingRight: 2, paddingLeft: 1, borderLeft: 1, height: 1})
  const root = box({width: 10, height: 1}, [kid])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(kid), [0, 0, 4, 1])
})

test('an empty node with only padding and border reports that extent as its size', () => {
  const kid = box({padding: 1, border: 1})
  const root = box({flexDirection: 'row', width: 20, height: 5, alignItems: 'flex-start'}, [kid])
  root.calculateLayout(20, 5)
  assert.deepEqual(quad(kid), [0, 0, 4, 4])
})

test('minWidth on a percentage basis clamps the flexed result', () => {
  const a = box({flexBasis: '10%', flexGrow: 1, minWidth: 6, height: 1})
  const b = box({flexBasis: '10%', flexGrow: 1, height: 1})
  const root = box({flexDirection: 'row', width: 20, height: 1}, [a, b])
  root.calculateLayout(20, 1)
  // Bases 2 and 2, free 16: naive 10 and 10, but a's minWidth 6 does not bind; final 10/10.
  assert.deepEqual(quad(a), [0, 0, 10, 1])
  assert.deepEqual(quad(b), [10, 0, 10, 1])
})
