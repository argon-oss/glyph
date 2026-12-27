/**
 * Invariants proven here:
 * - Padding and border shrink the content box from inside; margins sit
 *   outside the border box and push siblings; neither changes the meaning of
 *   `left`/`top` (positions include the node's leading margin).
 * - `gap` separates adjacent in-flow items on each axis, never before the
 *   first or after the last; `columnGap` applies on the row axis and `rowGap`
 *   on the column axis.
 * - The computed padding/border getters report the resolved insets.
 */
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {box, quad} from './helpers.ts'

test('padding moves children in by the padding on each side', () => {
  const kid = box({height: 1})
  const root = box({width: 10, height: 4, paddingTop: 1, paddingLeft: 2, paddingRight: 3}, [kid])
  root.calculateLayout(10, 4)
  // Content box: x from 2 to 7 (10 - 2 - 3 = 5 wide), y from 1.
  assert.deepEqual(quad(kid), [2, 1, 5, 1])
})

test('padding shorthand applies to all sides and paddingX/Y override the axes', () => {
  const kid = box({height: 1})
  const root = box({width: 12, height: 8, padding: 1, paddingX: 2, paddingY: 3}, [kid])
  root.calculateLayout(12, 8)
  assert.deepEqual(quad(kid), [2, 3, 8, 1])
  assert.equal(root.getComputedPadding('left'), 2)
  assert.equal(root.getComputedPadding('right'), 2)
  assert.equal(root.getComputedPadding('top'), 3)
  assert.equal(root.getComputedPadding('bottom'), 3)
  assert.equal(root.getComputedPadding('horizontal'), 4)
  assert.equal(root.getComputedPadding('vertical'), 6)
  assert.equal(root.getComputedPadding('all'), 10)
})

test('border shrinks the content box just like padding and is reported by getComputedBorder', () => {
  const kid = box({height: 1})
  const root = box({width: 10, height: 5, border: 1}, [kid])
  root.calculateLayout(10, 5)
  assert.deepEqual(quad(kid), [1, 1, 8, 1])
  assert.equal(root.getComputedBorder('all'), 4)
  assert.equal(root.getComputedBorder('left'), 1)
  assert.equal(root.getComputedBorder('start'), 1)
  assert.equal(root.getComputedBorder('end'), 1)
})

test('margin pushes a child from the content start and shrinks its stretched width', () => {
  const kid = box({height: 1, marginLeft: 2, marginRight: 3})
  const root = box({width: 10, height: 1}, [kid])
  root.calculateLayout(10, 1)
  assert.deepEqual(quad(kid), [2, 0, 5, 1])
})

test('marginTop and marginBottom separate stacked children in a column', () => {
  const a = box({height: 1, marginBottom: 1})
  const b = box({height: 1, marginTop: 2})
  const root = box({width: 5, height: 10}, [a, b])
  root.calculateLayout(5, 10)
  // a occupies its 1 cell plus a 1-cell bottom margin; b starts after its own
  // 2-cell top margin: 1 + 1 + 2 = 4.
  assert.deepEqual(quad(a), [0, 0, 5, 1])
  assert.deepEqual(quad(b), [0, 4, 5, 1])
})

test('padding, border and margin combine on one node (border box stays in place)', () => {
  const kid = box({height: 1, marginLeft: 1, marginRight: 1, paddingLeft: 1, border: 1})
  const root = box({width: 12, height: 3}, [kid])
  root.calculateLayout(12, 3)
  // Outer width 12, margins 2, so the border box is 10 wide at x = 1. The
  // height is content-sized: no content rows, plus top and bottom border.
  assert.deepEqual(quad(kid), [1, 0, 10, 2])
  assert.equal(kid.getComputedPadding('left'), 1)
  assert.equal(kid.getComputedPadding('top'), 0)
  assert.equal(kid.getComputedBorder('top'), 1)
})

test('a node with padding and border lays its children out inside them', () => {
  const inner = box({flexGrow: 1, height: 1})
  const mid = box({paddingLeft: 1, paddingRight: 1, borderTop: 1, borderBottom: 1, width: 10, height: 5}, [inner])
  const outer = box({paddingLeft: 2, width: 14, height: 8}, [mid])
  outer.calculateLayout(14, 8)
  // mid: x = 2, width 10, height 5; it stacks in the column, so its own
  // border box is unshifted on the main axis.
  assert.deepEqual(quad(mid), [2, 0, 10, 5])
  // Relative to mid's border box: no left border so x = left padding 1; y =
  // top border 1. The growing child fills the 3-cell content height.
  assert.deepEqual(quad(inner), [1, 1, 8, 3])
})

test('gap spaces adjacent row items and does not add space at the ends', () => {
  const kids = [box({width: 2, height: 1}), box({width: 2, height: 1}), box({width: 2, height: 1})]
  const root = box({flexDirection: 'row', width: 10, height: 1, gap: 1}, kids)
  root.calculateLayout(10, 1)
  assert.deepEqual(kids.map(quad), [[0, 0, 2, 1], [3, 0, 2, 1], [6, 0, 2, 1]])
})

test('columnGap separates columns and rowGap does not apply to a row', () => {
  const kids = [box({width: 2, height: 1}), box({width: 2, height: 1})]
  const root = box({flexDirection: 'row', width: 10, height: 3, columnGap: 3, rowGap: 9}, kids)
  root.calculateLayout(10, 3)
  assert.deepEqual(kids.map(quad), [[0, 0, 2, 1], [5, 0, 2, 1]])
})

test('rowGap separates rows in a column and columnGap does not apply', () => {
  const kids = [box({height: 2}), box({height: 1})]
  const root = box({flexDirection: 'column', width: 4, height: 10, rowGap: 2, columnGap: 9}, kids)
  root.calculateLayout(4, 10)
  assert.deepEqual(kids.map(quad), [[0, 0, 4, 2], [0, 4, 4, 1]])
})

test('rowGap separates wrapped lines', () => {
  const kids = [box({width: 4, height: 1}), box({width: 4, height: 1}), box({width: 4, height: 1})]
  const root = box({flexDirection: 'row', width: 8, height: 10, flexWrap: 'wrap', rowGap: 2, columnGap: 1}, kids)
  root.calculateLayout(8, 10)
  // Four wide plus a one-cell column gap plus four wide is 9 > 8, so every
  // item opens its own line; lines advance by 1 + rowGap 2 = 3.
  assert.deepEqual(kids.map(quad), [[0, 0, 4, 1], [0, 3, 4, 1], [0, 6, 4, 1]])
})

test('columnGap lets two items share a wrapped line when they fit', () => {
  const kids = [box({width: 4, height: 1}), box({width: 3, height: 1}), box({width: 4, height: 1})]
  const root = box({flexDirection: 'row', width: 8, height: 10, flexWrap: 'wrap', rowGap: 2, columnGap: 1}, kids)
  root.calculateLayout(8, 10)
  // 4 + gap 1 + 3 = 8 fits on line 0; the third wraps to y = 3.
  assert.deepEqual(kids.map(quad), [[0, 0, 4, 1], [5, 0, 3, 1], [0, 3, 4, 1]])
})

test('gap is counted as consumed space when flexing and justifying', () => {
  const a = box({flexGrow: 1, height: 1})
  const b = box({flexGrow: 1, height: 1})
  const root = box({flexDirection: 'row', width: 10, height: 1, gap: 2}, [a, b])
  root.calculateLayout(10, 1)
  // Free space after the 2-cell gap is 8: 4 each.
  assert.deepEqual(quad(a), [0, 0, 4, 1])
  assert.deepEqual(quad(b), [6, 0, 4, 1])
})

test('margins participate in line breaking for wrapped rows', () => {
  const a = box({width: 4, height: 1, marginRight: 2})
  const b = box({width: 4, height: 1, marginLeft: 1})
  const root = box({flexDirection: 'row', width: 9, height: 4, flexWrap: 'wrap'}, [a, b])
  root.calculateLayout(9, 4)
  // a needs 6, b needs 5: 6 + 5 = 11 > 9, so b wraps to y = 1 at x = 1 (its left margin).
  assert.deepEqual(quad(a), [0, 0, 4, 1])
  assert.deepEqual(quad(b), [1, 1, 4, 1])
})

test('margin on the main axis is included in a child position in justify-content: center', () => {
  const kid = box({width: 4, height: 1, marginLeft: 1, marginRight: 1})
  const root = box({flexDirection: 'row', width: 10, height: 1, justifyContent: 'center'}, [kid])
  root.calculateLayout(10, 1)
  // Outer box 6, free 4 -> leading 2, then the 1-cell left margin: x = 3.
  assert.deepEqual(quad(kid), [3, 0, 4, 1])
})

test('setMargin, setPadding, setBorder and setGap mirror the style input', () => {
  const kid = box({height: 1})
  const root = box({width: 12, height: 5})
  root.setPadding('horizontal', 1)
  root.setPadding('top', 2)
  root.setBorder('bottom', 1)
  root.setGap('column', 3)
  root.setGap('row', 4)
  root.calculateLayout(12, 5)
  kid.setMargin('left', 1)
  root.insertChild(kid, 0)
  root.calculateLayout(12, 5)
  // Content width 12 - 2 = 10; the kid's left margin 1 leaves a 9-wide border box.
  assert.deepEqual(quad(kid), [2, 2, 9, 1])
  assert.equal(root.getComputedPadding('horizontal'), 2)
  assert.equal(root.getComputedPadding('top'), 2)
  assert.equal(root.getComputedBorder('bottom'), 1)
  // Horizontal padding 2 * 1 + top 2 + bottom border 1 = 5; content 7 tall.
  const second = box({height: 1})
  root.insertChild(second, 1)
  root.calculateLayout(12, 5)
  // First row: kid 1 tall plus rowGap 4; content starts at y = 2.
  assert.deepEqual(quad(second), [1, 7, 10, 1])
})

test('padding shrinks a percentage child base against the content box', () => {
  const kid = box({width: '50%', height: 1})
  const root = box({flexDirection: 'row', width: 10, height: 3, padding: 1}, [kid])
  root.calculateLayout(10, 3)
  // Content width 10 - 2 = 8, 50% is 4; content starts at (1, 1).
  assert.deepEqual(quad(kid), [1, 1, 4, 1])
})
