/**
 * setCell and setText: the wide-pair invariant is enforced on every write.
 */

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {defaultStyle, type TextStyle} from '../../src/termio/index.ts'
import {createScreen, getCell, resizeScreen, setCell, setText} from './helpers.ts'

function styleWith(patch: Partial<TextStyle>): TextStyle {
  return {...defaultStyle(), ...patch}
}

const plain = {style: defaultStyle(), hyperlink: undefined, noSelect: false}

test('createScreen rejects negative, fractional and NaN dimensions', () => {
  for (const [width, height] of [[-1, 2], [2, -1], [1.5, 2], [2, 1.5], [Number.NaN, 2], [2, Number.NaN]] as const) {
    assert.throws(() => createScreen(width, height), RangeError, `${width}x${height}`)
  }
  assert.equal(createScreen(0, 0).width, 0)
})

test('resizeScreen rejects invalid dimensions and leaves the screen untouched', () => {
  const screen = createScreen(3, 1)
  setText(screen, 0, 0, 'abc', defaultStyle())
  for (const [width, height] of [[-1, 1], [1.5, 1], [Number.NaN, 1], [3, -1], [3, 1.5], [3, Number.NaN]] as const) {
    assert.throws(() => resizeScreen(screen, width, height), RangeError, `${width}x${height}`)
    assert.equal(screen.width, 3)
    assert.equal(screen.height, 1)
    assert.deepEqual([0, 1, 2].map((x) => getCell(screen, x, 0)?.text), ['a', 'b', 'c'])
  }
  resizeScreen(screen, 2, 2)
  assert.equal(screen.width, 2)
  assert.equal(screen.height, 2)
})

test('setText writes narrow clusters left to right and returns the next column', () => {
  const screen = createScreen(5, 1)
  const next = setText(screen, 1, 0, 'abc', defaultStyle())
  assert.equal(next, 4)
  assert.deepEqual([0, 1, 2, 3, 4].map((x) => getCell(screen, x, 0)), [
    {...plain, text: ' ', width: 1},
    {...plain, text: 'a', width: 1},
    {...plain, text: 'b', width: 1},
    {...plain, text: 'c', width: 1},
    {...plain, text: ' ', width: 1},
  ])
})

test('a wide cluster occupies two cells: a head and a spacer tail', () => {
  const screen = createScreen(4, 1)
  // CJK ideograph U+4E2D is wide; stringWidth('中') === 2.
  assert.equal(setText(screen, 1, 0, '中a', defaultStyle()), 4)
  assert.deepEqual(getCell(screen, 1, 0), {...plain, text: '中', width: 2})
  assert.deepEqual(getCell(screen, 2, 0), {...plain, text: ' ', width: 0})
  assert.deepEqual(getCell(screen, 3, 0), {...plain, text: 'a', width: 1})
})

test('writing a narrow cell over the head of a wide pair repairs the tail', () => {
  const screen = createScreen(4, 1)
  setText(screen, 0, 0, '中', defaultStyle())
  setCell(screen, 0, 0, {...plain, text: 'x', width: 1})
  assert.deepEqual(getCell(screen, 0, 0), {...plain, text: 'x', width: 1})
  assert.deepEqual(getCell(screen, 1, 0), {...plain, text: ' ', width: 1})
})

test('writing a narrow cell over the tail of a wide pair repairs the head', () => {
  const screen = createScreen(4, 1)
  setText(screen, 0, 0, '中', defaultStyle())
  setCell(screen, 1, 0, {...plain, text: 'y', width: 1})
  assert.deepEqual(getCell(screen, 0, 0), {...plain, text: ' ', width: 1})
  assert.deepEqual(getCell(screen, 1, 0), {...plain, text: 'y', width: 1})
})

test('writing a wide pair over two narrow cells replaces both and repairs neighbours', () => {
  const screen = createScreen(5, 1)
  setText(screen, 0, 0, 'abcde', defaultStyle())
  setCell(screen, 1, 0, {...plain, text: '中', width: 2})
  assert.deepEqual([0, 1, 2, 3].map((x) => getCell(screen, x, 0)?.text), ['a', '中', ' ', 'd'])
  assert.deepEqual([1, 2, 3].map((x) => getCell(screen, x, 0)?.width), [2, 0, 1])
})

test('a wide pair written over the tail of another wide pair repairs its head', () => {
  const screen = createScreen(5, 1)
  setText(screen, 0, 0, '中文', defaultStyle())
  setCell(screen, 1, 0, {...plain, text: '中', width: 2})
  // The new pair covers columns 1 and 2: column 0 was the tail's head and
  // the wide head at column 2 takes its tail at column 3 with it.
  assert.deepEqual([0, 1, 2, 3, 4].map((x) => getCell(screen, x, 0)?.text), [' ', '中', ' ', ' ', ' '])
  assert.deepEqual([0, 1, 2, 3, 4].map((x) => getCell(screen, x, 0)?.width), [1, 2, 0, 1, 1])
})

test('a wide cluster in the last column does not fit and is not written', () => {
  const screen = createScreen(3, 1)
  setCell(screen, 2, 0, {...plain, text: '中', width: 2})
  assert.deepEqual(getCell(screen, 2, 0), {...plain, text: ' ', width: 1})
  // setText stops at the cluster that does not fit and leaves earlier ones.
  assert.equal(setText(screen, 1, 0, 'ab中', defaultStyle()), 3)
  assert.deepEqual([1, 2].map((x) => getCell(screen, x, 0)?.text), ['a', 'b'])
})

test('zero-width combining mark attaches to the previous cluster written', () => {
  const screen = createScreen(4, 1)
  assert.equal(setText(screen, 0, 0, 'e\u0301x', defaultStyle()), 2)
  assert.equal(getCell(screen, 0, 0)?.text, 'e\u0301')
  assert.equal(getCell(screen, 1, 0)?.text, 'x')
})

test('zero-width mark attaches to the head of a wide cluster', () => {
  const screen = createScreen(4, 1)
  setText(screen, 0, 0, '中\u0301', defaultStyle())
  assert.equal(getCell(screen, 0, 0)?.text, '中\u0301')
  assert.equal(getCell(screen, 1, 0)?.width, 0)
})

test('a leading zero-width cluster with no previous cluster is dropped', () => {
  const screen = createScreen(4, 1)
  // U+0301 alone is a zero-width cluster; the following 'a' lands at column 0.
  assert.equal(setText(screen, 0, 0, '\u0301a', defaultStyle()), 1)
  assert.equal(getCell(screen, 0, 0)?.text, 'a')
})

test('a zero-width cluster after the last cluster still attaches to it', () => {
  const screen = createScreen(4, 1)
  assert.equal(setText(screen, 2, 0, '中\u0301', defaultStyle()), 4)
  assert.equal(getCell(screen, 2, 0)?.text, '中\u0301')
  assert.equal(getCell(screen, 3, 0)?.width, 0)
})

test('setCell and setText ignore out-of-bounds positions', () => {
  const screen = createScreen(2, 2)
  setCell(screen, -1, 0, {...plain, text: 'x', width: 1})
  setCell(screen, 2, 0, {...plain, text: 'x', width: 1})
  setCell(screen, 0, 2, {...plain, text: 'x', width: 1})
  assert.equal(getCell(screen, -1, 0), undefined)
  assert.equal(getCell(screen, 2, 0), undefined)
  assert.deepEqual(getCell(screen, 0, 0), {...plain, text: ' ', width: 1})
  assert.equal(setText(screen, 0, -1, 'ab', defaultStyle()), 0)
  assert.equal(setText(screen, 0, 2, 'ab', defaultStyle()), 0)
  assert.deepEqual(getCell(screen, 0, 0), {...plain, text: ' ', width: 1})
})

test('setText throws RangeError on newline or carriage return', () => {
  const screen = createScreen(4, 1)
  assert.throws(() => setText(screen, 0, 0, 'a\nb', defaultStyle()), RangeError)
  assert.throws(() => setText(screen, 0, 0, 'a\rb', defaultStyle()), RangeError)
  assert.throws(
    () => setText(screen, 0, 0, 'a\nb', defaultStyle()),
    /setText: newline in single-line text/,
  )
})

test('setText rejects control characters before writing anything', () => {
  const screen = createScreen(4, 1)
  setText(screen, 0, 0, 'ab', defaultStyle())
  for (const bad of ['z\tq', 'z\u001Bq', 'z\u0000q', 'z\u007Fq', 'z\u0085q']) {
    assert.throws(() => setText(screen, 0, 0, bad, defaultStyle()), RangeError, JSON.stringify(bad))
    // Even the valid prefix before the control was not written.
    assert.deepEqual([0, 1].map((x) => getCell(screen, x, 0)?.text), ['a', 'b'])
  }
})

test('combining marks, a ZWJ emoji and a variation selector still attach', () => {
  const screen = createScreen(6, 1)
  setText(screen, 0, 0, 'e\u0301', defaultStyle())
  assert.equal(getCell(screen, 0, 0)?.text, 'e\u0301')
  setText(screen, 1, 0, '👨‍👩‍👧', defaultStyle())
  assert.equal(getCell(screen, 1, 0)?.text, '👨‍👩‍👧')
  assert.equal(getCell(screen, 1, 0)?.width, 2)
  assert.equal(getCell(screen, 2, 0)?.width, 0)
  setText(screen, 3, 0, 'a\uFE0F', defaultStyle())
  assert.equal(getCell(screen, 3, 0)?.text, 'a\uFE0F')
  setText(screen, 4, 0, '❤️', defaultStyle())
  assert.equal(getCell(screen, 4, 0)?.text, '❤️')
})

test('setText applies style, hyperlink and noSelect to head and tail', () => {
  const screen = createScreen(4, 1)
  const bold = styleWith({bold: true, bg: {type: 'named', name: 'blue'}})
  setText(screen, 0, 0, '中', bold, {hyperlink: 'https://example.test', noSelect: true})
  const expected = {text: '中', width: 2, style: bold, hyperlink: 'https://example.test', noSelect: true}
  assert.deepEqual(getCell(screen, 0, 0), expected)
  assert.deepEqual(getCell(screen, 1, 0), {...expected, text: ' ', width: 0})
})

test('setCell rejects a spacer tail written without its head', () => {
  const screen = createScreen(4, 1)
  assert.throws(() => setCell(screen, 1, 0, {...plain, text: ' ', width: 0}), RangeError)
})

test('setText clips clusters that start before column zero without splitting pairs', () => {
  const screen = createScreen(4, 1)
  // Starting at -1: 'a' skipped, '中' spans 0..1, 'b' at 2.
  assert.equal(setText(screen, -1, 0, 'a中b', defaultStyle()), 3)
  assert.deepEqual([0, 1, 2].map((x) => getCell(screen, x, 0)?.text), ['中', ' ', 'b'])
  // Starting at -1 with a wide cluster at -1: it does not fit as a pair, so
  // it is skipped whole (no half pair at column 0) and 'b' lands at 1.
  setText(screen, -1, 0, '中b', defaultStyle())
  assert.equal(getCell(screen, 0, 0)?.text, ' ')
  assert.equal(getCell(screen, 1, 0)?.text, 'b')
})
