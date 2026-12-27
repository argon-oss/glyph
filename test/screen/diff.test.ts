/**
 * diff: minimal visual patches, wide pairs never split, coalescing rules.
 */

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {defaultStyle, type TextStyle} from '../../src/termio/index.ts'
import {shouldClearScreen, type Frame} from '../../src/frame/index.ts'
import {createScreen, diff, getCell, setCell, setText} from './helpers.ts'

function styleWith(patch: Partial<TextStyle>): TextStyle {
  return {...defaultStyle(), ...patch}
}

function texts(patches: ReturnType<typeof diff>): string[] {
  return patches.map((patch) => {
    if (patch.type !== 'text') throw new Error(`unexpected ${patch.type} patch`)
    return `${patch.x},${patch.y}:${JSON.stringify(patch.text)}`
  })
}

test('identical screens produce no patches', () => {
  const screen = createScreen(4, 2)
  setText(screen, 0, 0, 'ab', defaultStyle())
  setText(screen, 1, 1, '中', styleWith({bold: true}))
  setCell(screen, 3, 0, {text: ' ', width: 1, style: styleWith({bg: {type: 'named', name: 'red'}}), hyperlink: undefined, noSelect: false})
  assert.deepEqual(diff(screen, screen), [])
})

test('changed text produces one coalesced patch with the cell style', () => {
  const prev = createScreen(5, 1)
  const next = createScreen(5, 1)
  setText(prev, 1, 0, 'abc', defaultStyle())
  const bold = styleWith({bold: true})
  setText(next, 1, 0, 'axc', bold)
  const patches = diff(prev, next)
  assert.deepEqual(patches, [
    {type: 'text', x: 1, y: 0, text: 'axc', style: bold, hyperlink: undefined},
  ])
})

test('a style-only change with the same text produces a patch', () => {
  const prev = createScreen(3, 1)
  const next = createScreen(3, 1)
  setText(prev, 0, 0, 'a', defaultStyle())
  const red = styleWith({fg: {type: 'named', name: 'red'}})
  setText(next, 0, 0, 'a', red)
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 0, y: 0, text: 'a', style: red, hyperlink: undefined},
  ])
})

test('a hyperlink-only change produces a patch', () => {
  const prev = createScreen(3, 1)
  const next = createScreen(3, 1)
  setText(prev, 0, 0, 'a', defaultStyle())
  setText(next, 0, 0, 'a', defaultStyle(), {hyperlink: 'https://example.test'})
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 0, y: 0, text: 'a', style: defaultStyle(), hyperlink: 'https://example.test'},
  ])
})

test('invisible default-styled spaces are not emitted', () => {
  const prev = createScreen(4, 1)
  const next = createScreen(4, 1)
  setText(prev, 0, 0, 'a', defaultStyle())
  setText(next, 0, 0, 'a', defaultStyle())
  // Clear the rest explicitly: writing plain spaces changes nothing visible.
  setText(next, 1, 0, '   ', defaultStyle())
  assert.deepEqual(diff(prev, next), [])
})

test('a styled space on a first frame is emitted; a plain space is not', () => {
  const next = createScreen(4, 1)
  const bg = styleWith({bg: {type: 'named', name: 'blue'}})
  setCell(next, 1, 0, {text: ' ', width: 1, style: bg, hyperlink: undefined, noSelect: false})
  setText(next, 3, 0, ' ', defaultStyle())
  assert.deepEqual(diff(undefined, next), [
    {type: 'text', x: 1, y: 0, text: ' ', style: bg, hyperlink: undefined},
  ])
})

test('a styled space that replaces a glyph is emitted, and clearing a glyph emits a space', () => {
  const prev = createScreen(3, 1)
  const next = createScreen(3, 1)
  setText(prev, 0, 0, 'ab', defaultStyle())
  const inverse = styleWith({inverse: true})
  setCell(next, 0, 0, {text: ' ', width: 1, style: inverse, hyperlink: undefined, noSelect: false})
  // Column 2 stays empty in both: no patch for it.
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 0, y: 0, text: ' ', style: inverse, hyperlink: undefined},
    {type: 'text', x: 1, y: 0, text: ' ', style: defaultStyle(), hyperlink: undefined},
  ])
})

test('a wide head is emitted once and its tail never alone', () => {
  const next = createScreen(5, 1)
  const bold = styleWith({bold: true})
  setText(next, 1, 0, '中a', bold)
  assert.deepEqual(diff(undefined, next), [
    {type: 'text', x: 1, y: 0, text: '中', style: bold, hyperlink: undefined},
    {type: 'text', x: 3, y: 0, text: 'a', style: bold, hyperlink: undefined},
  ])
})

test('replacing a wide cluster with narrow text rewrites both pair columns as one run', () => {
  const prev = createScreen(4, 1)
  const next = createScreen(4, 1)
  setText(prev, 0, 0, '中a', defaultStyle())
  setText(next, 0, 0, 'xya', defaultStyle())
  // Column 0 changed from the wide head to 'x'; column 1 changed from the
  // spacer tail to 'y'; column 2 is unchanged 'a'.
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 0, y: 0, text: 'xy', style: defaultStyle(), hyperlink: undefined},
  ])
})

test('replacing narrow text with a wide cluster emits the head and skips the covered tail', () => {
  const prev = createScreen(4, 1)
  const next = createScreen(4, 1)
  setText(prev, 0, 0, 'abcd', defaultStyle())
  setText(next, 0, 0, 'a中b', defaultStyle())
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 1, y: 0, text: '中', style: defaultStyle(), hyperlink: undefined},
    {type: 'text', x: 3, y: 0, text: 'b', style: defaultStyle(), hyperlink: undefined},
  ])
})

test('erasing a wide cluster emits both pair columns as spaces', () => {
  const prev = createScreen(4, 1)
  const next = createScreen(4, 1)
  setText(prev, 0, 0, '中a', defaultStyle())
  setText(next, 0, 0, ' a', defaultStyle())
  // Column 0 becomes a space, column 1 becomes 'a' and column 2, formerly
  // 'a', becomes a space: one coalesced run.
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 0, y: 0, text: ' a ', style: defaultStyle(), hyperlink: undefined},
  ])
  setText(next, 0, 0, '  a', defaultStyle())
  // Head and tail both become spaces; column 2 keeps 'a'.
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 0, y: 0, text: '  ', style: defaultStyle(), hyperlink: undefined},
  ])
})

test('a wide cluster whose style changes is emitted once as a whole', () => {
  const prev = createScreen(4, 1)
  const next = createScreen(4, 1)
  setText(prev, 0, 0, '中', defaultStyle())
  const underline = styleWith({underline: 'single'})
  setText(next, 0, 0, '中', underline)
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 0, y: 0, text: '中', style: underline, hyperlink: undefined},
  ])
})

test('coalescing breaks at gaps, style changes and hyperlink changes', () => {
  const prev = createScreen(8, 1)
  const next = createScreen(8, 1)
  const bold = styleWith({bold: true})
  setText(next, 0, 0, 'ab', defaultStyle())
  // column 2 stays empty: a gap
  setText(next, 3, 0, 'cd', bold)
  // column 5 same style, different hyperlink
  setText(next, 5, 0, 'e', bold, {hyperlink: 'https://example.test'})
  // column 6: same hyperlink, same style
  setText(next, 6, 0, 'f', bold, {hyperlink: 'https://example.test'})
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 0, y: 0, text: 'ab', style: defaultStyle(), hyperlink: undefined},
    {type: 'text', x: 3, y: 0, text: 'cd', style: bold, hyperlink: undefined},
    {type: 'text', x: 5, y: 0, text: 'ef', style: bold, hyperlink: 'https://example.test'},
  ])
})

test('runs never merge across rows', () => {
  const prev = createScreen(3, 2)
  const next = createScreen(3, 2)
  setText(next, 0, 0, 'ab', defaultStyle())
  setText(next, 0, 1, 'cd', defaultStyle())
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 0, y: 0, text: 'ab', style: defaultStyle(), hyperlink: undefined},
    {type: 'text', x: 0, y: 1, text: 'cd', style: defaultStyle(), hyperlink: undefined},
  ])
})

test('a wide cluster stops a run and starts its own patch', () => {
  const prev = createScreen(6, 1)
  const next = createScreen(6, 1)
  setText(next, 0, 0, 'a中b', defaultStyle())
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 0, y: 0, text: 'a', style: defaultStyle(), hyperlink: undefined},
    {type: 'text', x: 1, y: 0, text: '中', style: defaultStyle(), hyperlink: undefined},
    {type: 'text', x: 3, y: 0, text: 'b', style: defaultStyle(), hyperlink: undefined},
  ])
})

test('first frame emits every painted cell in row-major order', () => {
  const next = createScreen(3, 2)
  setText(next, 0, 1, 'x', defaultStyle())
  setText(next, 0, 0, 'ab', defaultStyle())
  assert.deepEqual(texts(diff(undefined, next)), ['0,0:"ab"', '0,1:"x"'])
})

test('noSelect alone is not a visual difference', () => {
  const prev = createScreen(3, 1)
  const next = createScreen(3, 1)
  setText(prev, 0, 0, 'ab', defaultStyle())
  setText(next, 0, 0, 'ab', defaultStyle(), {noSelect: true})
  assert.deepEqual(diff(prev, next), [])
})

test('a cleared cell emits a plain space, coalesced with adjacent cleared cells', () => {
  const prev = createScreen(4, 1)
  const next = createScreen(4, 1)
  setText(prev, 0, 0, 'abcd', defaultStyle())
  setText(next, 0, 0, 'a', defaultStyle())
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 1, y: 0, text: '   ', style: defaultStyle(), hyperlink: undefined},
  ])
})

test('a narrower next screen erases the columns that only prev had, with no clear', () => {
  const prev = createScreen(5, 1)
  const next = createScreen(3, 1)
  setText(prev, 0, 0, 'abcde', defaultStyle())
  setText(next, 0, 0, 'abc', defaultStyle())
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 3, y: 0, text: '  ', style: defaultStyle(), hyperlink: undefined},
  ])
  const viewport = {width: 10, height: 2}
  const prevFrame: Frame = {screen: prev, viewport, cursor: {x: 0, y: 0, visible: true}, clear: null}
  assert.equal(
    shouldClearScreen(prevFrame, {screen: next, viewport, cursor: {x: 0, y: 0, visible: true}}),
    null,
  )
})

test('a shorter next screen erases the rows that only prev had', () => {
  const prev = createScreen(2, 3)
  const next = createScreen(2, 1)
  setText(prev, 0, 0, 'ab', defaultStyle())
  setText(prev, 0, 1, 'cd', defaultStyle())
  setText(prev, 0, 2, 'ef', defaultStyle())
  setText(next, 0, 0, 'ab', defaultStyle())
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 0, y: 1, text: '  ', style: defaultStyle(), hyperlink: undefined},
    {type: 'text', x: 0, y: 2, text: '  ', style: defaultStyle(), hyperlink: undefined},
  ])
})

test('a wide pair removed by shrinking erases both pair columns', () => {
  const prev = createScreen(4, 1)
  const next = createScreen(2, 1)
  setText(prev, 0, 0, 'ab中', defaultStyle())
  setText(next, 0, 0, 'ab', defaultStyle())
  // The removed head sat at column 2, its tail at column 3: both are blanked.
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 2, y: 0, text: '  ', style: defaultStyle(), hyperlink: undefined},
  ])
})

test('a decomposed cluster coalesces by columns, not UTF-16 length, into one patch', () => {
  const prev = createScreen(4, 1)
  const next = createScreen(4, 1)
  setText(next, 0, 0, 'e\u0301xy', defaultStyle())
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 0, y: 0, text: 'e\u0301xy', style: defaultStyle(), hyperlink: undefined},
  ])
})

test('diff does not decide a full clear when sizes differ', () => {
  const prev = createScreen(2, 1)
  const next = createScreen(3, 1)
  setText(prev, 0, 0, 'ab', defaultStyle())
  setText(next, 0, 0, 'abc', defaultStyle())
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 2, y: 0, text: 'c', style: defaultStyle(), hyperlink: undefined},
  ])
})

test('writing over a wide head with a styled narrow cell in the previous frame yields the new visual', () => {
  const prev = createScreen(4, 1)
  const next = createScreen(4, 1)
  const bold = styleWith({bold: true})
  setText(prev, 0, 0, '中', bold)
  setCell(next, 0, 0, {text: 'x', width: 1, style: defaultStyle(), hyperlink: undefined, noSelect: false})
  // 'x' at 0; column 1 changed from a wide tail to a plain blank, so the
  // pair is rewritten as one coalesced run 'x '.
  assert.deepEqual(diff(prev, next), [
    {type: 'text', x: 0, y: 0, text: 'x ', style: defaultStyle(), hyperlink: undefined},
  ])
  assert.equal(getCell(next, 1, 0)?.width, 1)
})
