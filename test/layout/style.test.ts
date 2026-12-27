/**
 * Declarative style inputs are validated at the boundary: a bad value throws a
 * `RangeError` naming the property before any field of the node changes, and
 * the expected defaults follow Yoga's (column, nowrap, no flexing).
 */
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {applyStyle, parseBasis, parseLength} from '../../src/layout/style.ts'
import {defaultNodeStyle} from '../../src/layout/types.ts'
import {createLayoutNode} from '../../src/layout/index.ts'

test('parseLength() accepts cells, percentages and auto and rejects non-finite numbers', () => {
  assert.deepEqual(parseLength(12, 'width'), {kind: 'points', value: 12})
  assert.deepEqual(parseLength(-3, 'left'), {kind: 'points', value: -3})
  assert.deepEqual(parseLength('50%', 'width'), {kind: 'percent', value: 50})
  assert.deepEqual(parseLength('-12.5%', 'left'), {kind: 'percent', value: -12.5})
  assert.deepEqual(parseLength('auto', 'width'), {kind: 'auto'})
  assert.throws(() => parseLength(Number.NaN, 'width'), /width: expected a finite number/)
  assert.throws(() => parseLength(Number.POSITIVE_INFINITY, 'height'), /height: expected a finite number/)
})

test('parseLength() rejects malformed percentage strings', () => {
  assert.throws(() => parseLength('50' as `${number}%`, 'width'), /width: expected a percentage/)
  assert.throws(() => parseLength('half' as `${number}%`, 'width'), /width: expected a percentage/)
  assert.throws(() => parseLength('50px' as `${number}%`, 'width'), /width: expected a percentage/)
})

test('parseBasis() accepts content in addition to sizes', () => {
  assert.deepEqual(parseBasis('content', 'flexBasis'), {kind: 'content'})
  assert.deepEqual(parseBasis('25%', 'flexBasis'), {kind: 'percent', value: 25})
  assert.deepEqual(parseBasis(4, 'flexBasis'), {kind: 'points', value: 4})
  assert.deepEqual(parseBasis('auto', 'flexBasis'), {kind: 'auto'})
})

test('applyStyle() starts from column, nowrap, stretch, non-flexing defaults', () => {
  const style = defaultNodeStyle()
  assert.equal(style.flexDirection, 'column')
  assert.equal(style.flexWrap, 'nowrap')
  assert.equal(style.alignItems, 'stretch')
  assert.equal(style.alignSelf, 'auto')
  assert.equal(style.justifyContent, 'flex-start')
  assert.equal(style.flexGrow, 0)
  assert.equal(style.flexShrink, 0)
  assert.deepEqual(style.flexBasis, {kind: 'auto'})
  assert.deepEqual(style.width, {kind: 'auto'})
  assert.deepEqual(style.margin, {top: 0, right: 0, bottom: 0, left: 0})
  assert.equal(style.positionType, 'relative')
  assert.equal(style.display, 'flex')
  assert.equal(style.overflow, 'visible')
  assert.equal(style.aspectRatio, null)
})

test('applyStyle() reports whether anything changed', () => {
  const style = defaultNodeStyle()
  assert.equal(applyStyle(style, {width: 10}), true)
  assert.equal(applyStyle(style, {width: 10}), false)
  assert.equal(applyStyle(style, {}), false)
  assert.equal(applyStyle(style, {width: 'auto'}), true)
  assert.equal(applyStyle(style, {flexBasis: 'content'}), true)
  assert.equal(applyStyle(style, {flexBasis: 'content'}), false)
})

test('applyStyle() expands shorthands before side-specific values', () => {
  const style = defaultNodeStyle()
  applyStyle(style, {margin: 1, marginX: 2, marginTop: 3, marginLeft: 4})
  assert.deepEqual(style.margin, {top: 3, right: 2, bottom: 1, left: 4})
  applyStyle(style, {padding: 5, paddingY: 6, paddingBottom: 7})
  assert.deepEqual(style.padding, {top: 6, right: 5, bottom: 7, left: 5})
  applyStyle(style, {border: 1, borderRight: 0})
  assert.deepEqual(style.border, {top: 1, right: 0, bottom: 1, left: 1})
  applyStyle(style, {gap: 2, rowGap: 5})
  assert.equal(style.rowGap, 5)
  assert.equal(style.columnGap, 2)
  applyStyle(style, {rowGap: 3, gap: 4})
  assert.equal(style.rowGap, 3)
  assert.equal(style.columnGap, 4)
})

test('applyStyle() rejects invalid input without mutating the style', () => {
  const style = defaultNodeStyle()
  assert.throws(() => applyStyle(style, {width: 5, height: Number.NaN}), /height: expected a finite number/)
  assert.deepEqual(style.width, {kind: 'auto'})
  assert.throws(() => applyStyle(style, {margin: -1}), /margin: expected a non-negative/)
  assert.throws(() => applyStyle(style, {paddingX: Number.NaN}), /paddingX: expected a finite/)
  assert.throws(() => applyStyle(style, {flexGrow: -0.5}), /flexGrow: expected a non-negative/)
  assert.throws(() => applyStyle(style, {gap: Number.POSITIVE_INFINITY}), /gap: expected a finite/)
  assert.throws(() => applyStyle(style, {aspectRatio: -1}), /aspectRatio: expected a non-negative/)
  assert.throws(() => applyStyle(style, {aspectRatio: Number.NaN}), /aspectRatio: expected a finite/)
  assert.throws(() => applyStyle(style, {width: 5, height: -1}), /height: expected a non-negative/)
  assert.deepEqual(style.width, {kind: 'auto'})
  assert.deepEqual(style.padding, {top: 0, right: 0, bottom: 0, left: 0})
})

test('resetStyle() restores every property to the default column container', () => {
  const node = createLayoutNode()
  node.setStyle({
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    aspectRatio: 2,
    width: 10,
    height: 4,
    padding: 1,
    border: 1,
    margin: 1,
    display: 'none',
    position: 'absolute',
    top: 2,
  })
  node.resetStyle()
  node.calculateLayout(20, 10)
  assert.deepEqual(
    {width: node.getComputedWidth(), height: node.getComputedHeight(), display: node.getDisplay()},
    {width: 20, height: 10, display: 'flex'},
  )
  const child = createLayoutNode()
  child.setHeight(1)
  node.insertChild(child, 0)
  node.resetStyle()
  node.calculateLayout(20, 10)
  // Default direction is column: the child sits below nothing and stretches to the row width.
  assert.equal(child.getComputedWidth(), 20)
  assert.equal(child.getComputedHeight(), 1)
})
