/**
 * clearRegion, blitRegion, shiftRows, markNoSelect and fillBackground:
 * clamping, wide-pair boundary repair, scroll direction and vacated rows.
 */

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {defaultStyle, type TextStyle} from '../../src/termio/index.ts'
import {
  blitRegion,
  clearRegion,
  createScreen,
  diff,
  fillBackground,
  getCell,
  markNoSelect,
  setText,
  shiftRows,
} from './helpers.ts'

function styleWith(patch: Partial<TextStyle>): TextStyle {
  return {...defaultStyle(), ...patch}
}

function rowTexts(screen: Parameters<typeof getCell>[0], y: number): string[] {
  return Array.from({length: screen.width}, (_, x) => getCell(screen, x, y)?.text ?? '?')
}

const empty = {text: ' ', width: 1, style: defaultStyle(), hyperlink: undefined, noSelect: false}

test('clearRegion clears the clamped rectangle and ignores the outside', () => {
  const screen = createScreen(4, 2)
  setText(screen, 0, 0, 'abcd', defaultStyle())
  setText(screen, 0, 1, 'efgh', defaultStyle())
  clearRegion(screen, {x: -1, y: 0, width: 3, height: 1})
  assert.equal(rowTexts(screen, 0).join(''), '  cd')
  assert.equal(rowTexts(screen, 1).join(''), 'efgh')
  clearRegion(screen, {x: 10, y: 10, width: 5, height: 5})
  assert.equal(rowTexts(screen, 1).join(''), 'efgh')
})

test('clearRegion with a fill applies the fill style to the region', () => {
  const screen = createScreen(3, 1)
  const fill = {text: ' ', width: 1 as const, style: styleWith({bg: {type: 'named', name: 'red'}}), hyperlink: undefined, noSelect: false}
  clearRegion(screen, {x: 1, y: 0, width: 1, height: 1}, fill)
  assert.deepEqual(getCell(screen, 0, 0), empty)
  assert.deepEqual(getCell(screen, 1, 0), fill)
  assert.deepEqual(getCell(screen, 2, 0), empty)
})

test('clearRegion rejects a wide fill', () => {
  const screen = createScreen(3, 1)
  const wide = {text: '中', width: 2 as const, style: defaultStyle(), hyperlink: undefined, noSelect: false}
  assert.throws(() => clearRegion(screen, {x: 0, y: 0, width: 1, height: 1}, wide), RangeError)
})

test('clearRegion cutting a wide pair repairs the half outside the region', () => {
  const screen = createScreen(4, 1)
  setText(screen, 0, 0, '中文', defaultStyle())
  // Columns 1..2: tail of the first pair and head of the second.
  clearRegion(screen, {x: 1, y: 0, width: 2, height: 1})
  assert.deepEqual([0, 1, 2, 3].map((x) => getCell(screen, x, 0)), [empty, empty, empty, empty])
  setText(screen, 0, 0, '中文', defaultStyle())
  // Clearing the tail alone clears the head too.
  clearRegion(screen, {x: 1, y: 0, width: 1, height: 1})
  assert.deepEqual(getCell(screen, 0, 0), empty)
  setText(screen, 0, 0, '中文', defaultStyle())
  // Clearing the head alone clears the tail too.
  clearRegion(screen, {x: 2, y: 0, width: 1, height: 1})
  assert.deepEqual(getCell(screen, 3, 0), empty)
})

test('blitRegion copies a clamped source region to the destination', () => {
  const src = createScreen(4, 2)
  const dst = createScreen(5, 3)
  setText(src, 0, 0, 'abcd', defaultStyle())
  setText(src, 0, 1, 'efgh', defaultStyle())
  blitRegion(dst, src, {x: 1, y: 0, width: 3, height: 2}, 0, 1)
  assert.equal(rowTexts(dst, 0).join(''), '     ')
  assert.equal(rowTexts(dst, 1).join(''), 'bcd  ')
  assert.equal(rowTexts(dst, 2).join(''), 'fgh  ')
  // Source rectangle entirely outside the source is a no-op.
  blitRegion(dst, src, {x: 9, y: 9, width: 2, height: 2}, 0, 0)
  assert.equal(rowTexts(dst, 1).join(''), 'bcd  ')
})

test('blitRegion copies a wide cluster as a head and a tail', () => {
  const src = createScreen(4, 1)
  const dst = createScreen(6, 1)
  setText(src, 0, 0, 'a中b', defaultStyle())
  blitRegion(dst, src, {x: 0, y: 0, width: 4, height: 1}, 1, 0)
  assert.deepEqual(rowTexts(dst, 0), [' ', 'a', '中', ' ', 'b', ' '])
  assert.equal(getCell(dst, 3, 0)?.width, 0)
})

test('blitRegion cutting a wide pair blanks the orphan half with the cluster style', () => {
  const src = createScreen(4, 1)
  const dst = createScreen(6, 1)
  const bold = styleWith({bold: true})
  setText(src, 0, 0, 'a中b', bold)
  // Source starts at the tail of the wide pair (column 2).
  blitRegion(dst, src, {x: 2, y: 0, width: 2, height: 1}, 0, 0)
  assert.deepEqual(getCell(dst, 0, 0), {...empty, style: bold})
  assert.equal(getCell(dst, 1, 0)?.text, 'b')
})

test('blitRegion repairs wide pairs at the destination boundary', () => {
  const dst = createScreen(5, 1)
  setText(dst, 0, 0, '中文', defaultStyle())
  const src = createScreen(2, 1)
  setText(src, 0, 0, 'xy', defaultStyle())
  // Overwrites the tail of the first pair (column 1): its head is repaired.
  blitRegion(dst, src, {x: 0, y: 0, width: 1, height: 1}, 1, 0)
  assert.deepEqual(rowTexts(dst, 0), [' ', 'x', '文', ' ', ' '])
  assert.equal(getCell(dst, 0, 0)?.width, 1)
  assert.equal(getCell(dst, 2, 0)?.width, 2)
  assert.equal(getCell(dst, 3, 0)?.width, 0)
  // Overwrites the head of the remaining pair (column 2): its tail is repaired.
  blitRegion(dst, src, {x: 1, y: 0, width: 1, height: 1}, 2, 0)
  assert.deepEqual(rowTexts(dst, 0), [' ', 'x', 'y', ' ', ' '])
  assert.equal(getCell(dst, 3, 0)?.width, 1)
})

test('blitRegion wide cluster that does not fit at the destination blanks its head column', () => {
  const src = createScreen(2, 1)
  const dst = createScreen(5, 1)
  const bold = styleWith({bold: true})
  setText(src, 0, 0, '中', bold)
  blitRegion(dst, src, {x: 0, y: 0, width: 2, height: 1}, 4, 0)
  assert.deepEqual(getCell(dst, 4, 0), {...empty, style: bold})
  blitRegion(dst, src, {x: 0, y: 0, width: 2, height: 1}, 3, 0)
  assert.equal(getCell(dst, 3, 0)?.text, '中')
  assert.equal(getCell(dst, 4, 0)?.width, 0)
})

test('blitRegion with a wide head clipped by the left destination edge blanks the tail column', () => {
  const dst = createScreen(4, 1)
  setText(dst, 0, 0, 'WXYZ', defaultStyle())
  const src = createScreen(3, 1)
  const bold = styleWith({bold: true})
  setText(src, 0, 0, '中b', bold)
  // Head at -1, tail maps to column 0: that column becomes a blank with
  // the head's style instead of keeping the stale 'W'.
  blitRegion(dst, src, {x: 0, y: 0, width: 3, height: 1}, -1, 0)
  assert.equal(rowTexts(dst, 0).join(''), ' bYZ')
  assert.deepEqual(getCell(dst, 0, 0), {...empty, style: bold})
})

test('blitRegion with both wide halves outside the left edge writes nothing for the pair', () => {
  const dst = createScreen(4, 1)
  setText(dst, 0, 0, 'WXYZ', defaultStyle())
  const src = createScreen(2, 1)
  setText(src, 0, 0, '中', defaultStyle())
  blitRegion(dst, src, {x: 0, y: 0, width: 2, height: 1}, -2, 0)
  assert.equal(rowTexts(dst, 0).join(''), 'WXYZ')
})

test('blitRegion from a screen onto itself behaves like a copy', () => {
  const screen = createScreen(5, 1)
  setText(screen, 0, 0, 'abcde', defaultStyle())
  blitRegion(screen, screen, {x: 0, y: 0, width: 4, height: 1}, 1, 0)
  assert.equal(rowTexts(screen, 0).join(''), 'aabcd')
})

test('blitRegion onto itself shifted down across rows copies the snapshot, not a smear', () => {
  const screen = createScreen(2, 3)
  setText(screen, 0, 0, 'a0', defaultStyle())
  setText(screen, 0, 1, 'b0', defaultStyle())
  setText(screen, 0, 2, 'c0', defaultStyle())
  blitRegion(screen, screen, {x: 0, y: 0, width: 2, height: 2}, 0, 1)
  assert.deepEqual([0, 1, 2].map((y) => rowTexts(screen, y).join('')), ['a0', 'a0', 'b0'])
})

test('shiftRows with a positive count scrolls content up and empties the bottom', () => {
  const screen = createScreen(2, 4)
  for (let y = 0; y < 4; y++) setText(screen, 0, y, `r${y}`, defaultStyle())
  shiftRows(screen, 0, 4, 1)
  assert.deepEqual([0, 1, 2, 3].map((y) => rowTexts(screen, y).join('')), ['r1', 'r2', 'r3', '  '])
  shiftRows(screen, 0, 3, 2)
  assert.deepEqual([0, 1, 2, 3].map((y) => rowTexts(screen, y).join('')), ['r3', '  ', '  ', '  '])
})

test('shiftRows with a negative count scrolls content down and empties the top', () => {
  const screen = createScreen(2, 4)
  for (let y = 0; y < 4; y++) setText(screen, 0, y, `r${y}`, defaultStyle())
  shiftRows(screen, 1, 4, -1)
  assert.deepEqual([0, 1, 2, 3].map((y) => rowTexts(screen, y).join('')), ['r0', '  ', 'r1', 'r2'])
})

test('shiftRows is bounded to [top, bottom), the screen, and empties on a full shift', () => {
  const screen = createScreen(2, 3)
  for (let y = 0; y < 3; y++) setText(screen, 0, y, `r${y}`, defaultStyle())
  shiftRows(screen, -2, 2, 1)
  assert.deepEqual([0, 1, 2].map((y) => rowTexts(screen, y).join('')), ['r1', '  ', 'r2'])
  shiftRows(screen, 0, 99, 5)
  assert.deepEqual([0, 1, 2].map((y) => rowTexts(screen, y).join('')), ['  ', '  ', '  '])
  setText(screen, 0, 1, 'k', defaultStyle())
  shiftRows(screen, 2, 2, 1)
  shiftRows(screen, 0, 3, 0)
  assert.equal(getCell(screen, 0, 1)?.text, 'k')
})

test('shiftRows rejects a fractional or NaN count and leaves rows untouched', () => {
  const screen = createScreen(2, 3)
  for (let y = 0; y < 3; y++) setText(screen, 0, y, `r${y}`, defaultStyle())
  for (const count of [1.5, -0.5, Number.NaN]) {
    assert.throws(() => shiftRows(screen, 0, 3, count), RangeError, String(count))
  }
  assert.deepEqual([0, 1, 2].map((y) => rowTexts(screen, y).join('')), ['r0', 'r1', 'r2'])
})

test('shiftRows rejects fractional or NaN top and bottom and leaves rows untouched', () => {
  const screen = createScreen(2, 3)
  setText(screen, 0, 0, 'aa', defaultStyle())
  setText(screen, 0, 1, 'bb', defaultStyle())
  setText(screen, 0, 2, 'cc', defaultStyle())
  for (const [top, bottom] of [
    [0.5, 2.5],
    [Number.NaN, 3],
    [0, Number.NaN],
    [0, 2.5],
    [Number.POSITIVE_INFINITY, 3],
  ] as const) {
    assert.throws(() => shiftRows(screen, top, bottom, 1), RangeError, `${top},${bottom}`)
  }
  assert.deepEqual([0, 1, 2].map((y) => rowTexts(screen, y).join('')), ['aa', 'bb', 'cc'])
})

test('a rejected shiftRows leaves a wide pair in the rows intact', () => {
  const screen = createScreen(3, 2)
  setText(screen, 0, 0, '中a', defaultStyle())
  setText(screen, 0, 1, 'bb', defaultStyle())
  assert.throws(() => shiftRows(screen, 0.5, 2, 1), RangeError)
  assert.deepEqual(rowTexts(screen, 0), ['中', ' ', 'a'])
  assert.deepEqual([0, 1, 2].map((x) => getCell(screen, x, 0)?.width), [2, 0, 1])
  assert.equal(rowTexts(screen, 1).join(''), 'bb ')
})

test('shiftRows moves wide pairs intact', () => {
  const screen = createScreen(3, 2)
  setText(screen, 0, 1, '中a', defaultStyle())
  shiftRows(screen, 0, 2, 1)
  assert.deepEqual(rowTexts(screen, 0), ['中', ' ', 'a'])
  assert.equal(getCell(screen, 1, 0)?.width, 0)
  assert.deepEqual(rowTexts(screen, 1), [' ', ' ', ' '])
})

test('markNoSelect marks and unmarks the clamped rect only', () => {
  const screen = createScreen(4, 3)
  markNoSelect(screen, {x: 1, y: 1, width: 2, height: 1}, true)
  assert.equal(getCell(screen, 1, 1)?.noSelect, true)
  assert.equal(getCell(screen, 2, 1)?.noSelect, true)
  assert.equal(getCell(screen, 0, 1)?.noSelect, false)
  assert.equal(getCell(screen, 3, 1)?.noSelect, false)
  assert.equal(getCell(screen, 1, 0)?.noSelect, false)
  markNoSelect(screen, {x: 0, y: 0, width: 4, height: 3}, false)
  assert.equal(getCell(screen, 1, 1)?.noSelect, false)
})

test('markNoSelect from-left-edge marks from column zero to the rect right edge', () => {
  const screen = createScreen(5, 3)
  markNoSelect(screen, {x: 2, y: 1, width: 2, height: 1}, 'from-left-edge')
  for (let x = 0; x < 5; x++) {
    assert.equal(getCell(screen, x, 1)?.noSelect, x <= 3, `column ${x}`)
    assert.equal(getCell(screen, x, 0)?.noSelect, false)
    assert.equal(getCell(screen, x, 2)?.noSelect, false)
  }
})

test('markNoSelect leaves text, style and wide pairing untouched', () => {
  const screen = createScreen(3, 1)
  const bold = styleWith({bold: true})
  setText(screen, 0, 0, '中a', bold)
  markNoSelect(screen, {x: 0, y: 0, width: 3, height: 1}, true)
  assert.deepEqual(getCell(screen, 0, 0), {text: '中', width: 2, style: bold, hyperlink: undefined, noSelect: true})
  assert.deepEqual(getCell(screen, 1, 0), {text: ' ', width: 0, style: bold, hyperlink: undefined, noSelect: true})
  assert.deepEqual(getCell(screen, 2, 0), {text: 'a', width: 1, style: bold, hyperlink: undefined, noSelect: true})
})

test('fillBackground sets the background on cells and blank spaces, keeping the rest', () => {
  const screen = createScreen(4, 1)
  const bold = styleWith({bold: true})
  setText(screen, 0, 0, 'ab', bold, {hyperlink: 'https://example.test'})
  const blue = {type: 'named' as const, name: 'blue' as const}
  // Fills columns 1 and 2 only.
  fillBackground(screen, {x: 1, y: 0, width: 2, height: 1}, blue)
  assert.deepEqual(getCell(screen, 0, 0), {
    text: 'a',
    width: 1,
    style: bold,
    hyperlink: 'https://example.test',
    noSelect: false,
  })
  assert.deepEqual(getCell(screen, 1, 0), {
    text: 'b',
    width: 1,
    style: {...bold, bg: blue},
    hyperlink: 'https://example.test',
    noSelect: false,
  })
  assert.deepEqual(getCell(screen, 2, 0), {...empty, style: {...defaultStyle(), bg: blue}})
  fillBackground(screen, {x: 0, y: 0, width: 1, height: 1}, blue)
  assert.deepEqual(getCell(screen, 0, 0)?.style, {...bold, bg: blue})
  assert.deepEqual(getCell(screen, 3, 0), empty)
})

test('fillBackground preserves wide pairing when the region cuts a pair', () => {
  const screen = createScreen(3, 1)
  setText(screen, 0, 0, '中', defaultStyle())
  const red = {type: 'named' as const, name: 'red' as const}
  fillBackground(screen, {x: 0, y: 0, width: 1, height: 1}, red)
  assert.equal(getCell(screen, 0, 0)?.width, 2)
  assert.equal(getCell(screen, 1, 0)?.width, 0)
  assert.deepEqual(getCell(screen, 0, 0)?.style.bg, red)
  assert.deepEqual(getCell(screen, 1, 0)?.style.bg, red)
})

test('markNoSelect on a wide head marks its tail, and clearing the tail only clears both', () => {
  const screen = createScreen(4, 1)
  setText(screen, 0, 0, '中a', defaultStyle())
  markNoSelect(screen, {x: 0, y: 0, width: 1, height: 1}, true)
  assert.equal(getCell(screen, 0, 0)?.noSelect, true)
  assert.equal(getCell(screen, 1, 0)?.noSelect, true)
  assert.equal(getCell(screen, 2, 0)?.noSelect, false)
  markNoSelect(screen, {x: 1, y: 0, width: 1, height: 1}, false)
  assert.equal(getCell(screen, 0, 0)?.noSelect, false)
  assert.equal(getCell(screen, 1, 0)?.noSelect, false)
})

test('markNoSelect from-left-edge propagates to the tail of a pair cut by the right edge', () => {
  const screen = createScreen(5, 1)
  setText(screen, 0, 0, '中ab', defaultStyle())
  markNoSelect(screen, {x: 0, y: 0, width: 1, height: 1}, 'from-left-edge')
  assert.equal(getCell(screen, 0, 0)?.noSelect, true)
  assert.equal(getCell(screen, 1, 0)?.noSelect, true)
  assert.equal(getCell(screen, 2, 0)?.noSelect, false)
})

test('fillBackground on a wide tail only changes both halves and the head diffs', () => {
  const prev = createScreen(3, 1)
  const next = createScreen(3, 1)
  setText(prev, 0, 0, '中', defaultStyle())
  setText(next, 0, 0, '中', defaultStyle())
  const red = {type: 'named' as const, name: 'red' as const}
  fillBackground(next, {x: 1, y: 0, width: 1, height: 1}, red)
  const filled = {...defaultStyle(), bg: red}
  assert.deepEqual(getCell(next, 0, 0)?.style, filled)
  assert.deepEqual(getCell(next, 1, 0)?.style, filled)
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 0, y: 0, text: '中', style: filled, hyperlink: undefined},
  ])
})

test('fillBackground across a pair boundary updates both halves of each cut pair', () => {
  const screen = createScreen(5, 1)
  setText(screen, 0, 0, '中文a', defaultStyle())
  const red = {type: 'named' as const, name: 'red' as const}
  // Columns 1..2: the tail of the first pair and the head of the second.
  fillBackground(screen, {x: 1, y: 0, width: 2, height: 1}, red)
  for (const x of [0, 1, 2, 3]) assert.deepEqual(getCell(screen, x, 0)?.style.bg, red, `column ${x}`)
  assert.deepEqual(getCell(screen, 4, 0)?.style.bg, {type: 'default'})
  assert.deepEqual([0, 1, 2, 3, 4].map((x) => getCell(screen, x, 0)?.width), [2, 0, 2, 0, 1])
})
