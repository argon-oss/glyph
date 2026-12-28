/**
 * paint: styled text lines, wrapping, truncation, hyperlinks and selection.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {
  appendChild,
  createElement,
  createText,
  layoutText,
  setStyle,
  textSegments,
  type DOMElement,
  type ElementStyle,
  type TextStyles,
} from '../../src/dom/index.ts'
import {paint, type Painted} from '../../src/frame/index.ts'
import {createRenderer} from '../../src/renderer/index.ts'
import {getCell, type Cell, type Screen} from '../../src/screen/index.ts'
import {type TextWrapMode} from '../../src/text/index.ts'
import {defaultStyle, type Color, type TextStyle} from '../../src/termio/index.ts'

const RED: Color = {type: 'named', name: 'red'}
const BLUE: Color = {type: 'named', name: 'blue'}
const GREEN: Color = {type: 'named', name: 'green'}

function box(style: ElementStyle = {}, ...children: DOMElement[]): DOMElement {
  const element = createElement('glyph-box')
  setStyle(element, style)
  for (const child of children) appendChild(element, child)
  return element
}

function text(content: string, style: ElementStyle = {}): DOMElement {
  const element = createElement('glyph-text')
  setStyle(element, style)
  appendChild(element, createText(content))
  return element
}

function root(...children: DOMElement[]): DOMElement {
  const element = createElement('glyph-root')
  for (const child of children) appendChild(element, child)
  return element
}

function cell(painted: Painted, x: number, y: number): Cell {
  const found = getCell(painted.screen, x, y)
  assert.ok(found !== undefined, `cell (${x}, ${y}) must exist`)
  return found
}

function row(painted: Painted, y: number): string {
  let line = ''
  for (let x = 0; x < painted.screen.width; x++) line += cell(painted, x, y).text
  return line
}

function textOf(screen: Screen): string[] {
  const rows: string[] = []
  for (let y = 0; y < screen.height; y++) {
    let line = ''
    for (let x = 0; x < screen.width; x++) {
      line += getCell(screen, x, y)?.text ?? ' '
    }
    rows.push(line)
  }
  return rows
}

test('plain ASCII and wide CJK clusters land at the right cells with their width', () => {
  const app = root(box({layout: {alignItems: 'flex-start'}}, text('a你b好')))
  const painted = paint(app, {width: 10, height: 1})
  // Spacer tails read as spaces; widths distinguish them from narrow gaps.
  assert.equal(row(painted, 0), 'a你 b好     ')
  assert.equal(cell(painted, 0, 0).width, 1)
  assert.equal(cell(painted, 1, 0).text, '你')
  assert.equal(cell(painted, 1, 0).width, 2)
  assert.equal(cell(painted, 2, 0).width, 0)
  assert.equal(cell(painted, 3, 0).text, 'b')
  assert.equal(cell(painted, 4, 0).text, '好')
  assert.equal(cell(painted, 4, 0).width, 2)
  assert.equal(cell(painted, 5, 0).width, 0)
  assert.deepEqual(cell(painted, 0, 0).style, defaultStyle())
})

test('bold, color and segment bg reach the cell; spaces inside text keep the segment bg', () => {
  const styled: TextStyles = {bold: true, color: RED, backgroundColor: GREEN}
  const element = createElement('glyph-text')
  setStyle(element, {text: styled})
  appendChild(element, createText('ab cd'))
  const space = createElement('glyph-virtual-text')
  setStyle(space, {text: {color: BLUE, italic: true}})
  appendChild(space, createText('!'))
  appendChild(element, space)
  const painted = paint(root(box({layout: {alignItems: 'flex-start'}}, element)), {width: 10, height: 1})
  const expected: TextStyle = {...defaultStyle(), bold: true, fg: RED, bg: GREEN}
  for (const x of [0, 1, 2, 3, 4]) {
    assert.deepEqual(cell(painted, x, 0).style, expected, `x=${x}`)
  }
  assert.equal(cell(painted, 2, 0).text, ' ')
  assert.equal(cell(painted, 5, 0).text, '!')
  // A virtual-text child inherits the parent's text style and overlays only its own.
  assert.deepEqual(cell(painted, 5, 0).style, {...expected, fg: BLUE, italic: true})
  assert.equal(cell(painted, 5, 0).hyperlink, undefined)
})

test('a glyph-link sets hyperlink only on the cells of its own text', () => {
  const m = createRenderer({onCommit: () => {}})
  m.render(
    h('glyph-box', {style: {layout: {alignItems: 'flex-start'}}},
      h('glyph-text', null, 'see ', h('glyph-link', {href: 'https://example.test'}, 'docs'), ' now'),
    ),
  )
  const painted = paint(m.element, {width: 14, height: 1})
  assert.equal(row(painted, 0), 'see docs now  ')
  for (const x of [0, 1, 2, 3, 8, 9, 10, 11]) assert.equal(cell(painted, x, 0).hyperlink, undefined, `x=${x}`)
  for (const x of [4, 5, 6, 7]) assert.equal(cell(painted, x, 0).hyperlink, 'https://example.test', `x=${x}`)
  // The link's style comes from the text element, not from the link itself.
  assert.equal(cell(painted, 4, 0).style.bold, false)
})

test('textSegments drives painted styles: each cluster carries its merged segment style', () => {
  const element = createElement('glyph-text')
  setStyle(element, {text: {color: RED}})
  const inner = createElement('glyph-virtual-text')
  setStyle(inner, {text: {color: BLUE, bold: true}})
  appendChild(inner, createText('xy'))
  appendChild(element, createText('ab'))
  appendChild(element, inner)
  const segments = textSegments(element)
  assert.equal(segments.length, 2)
  const painted = paint(root(box({layout: {alignItems: 'flex-start'}}, element)), {width: 6, height: 1})
  assert.deepEqual(cell(painted, 0, 0).style, {...defaultStyle(), fg: RED})
  assert.deepEqual(cell(painted, 1, 0).style, {...defaultStyle(), fg: RED})
  assert.deepEqual(cell(painted, 2, 0).style, {...defaultStyle(), fg: BLUE, bold: true})
  assert.deepEqual(cell(painted, 3, 0).style, {...defaultStyle(), fg: BLUE, bold: true})
})

test('a paragraph wraps to the same lines as layoutText and fills the computed height', () => {
  for (const width of [5, 8, 12]) {
    const paragraph = 'the quick brown fox jumps over the lazy dog'
    const element = text(paragraph, {layout: {width}})
    const app = root(box({}, element))
    const painted = paint(app, {width, height: 20})
    const rect = painted.rects.get(element)
    assert.ok(rect !== undefined)
    const expected = layoutText(element, width)
    assert.equal(rect.height, expected.length, `height at width ${width}`)
    assert.deepEqual(expected.length > 0, true)
    const expectedRows = [...expected]
    while (expectedRows.length < painted.screen.height) expectedRows.push('')
    assert.deepEqual(
      textOf(painted.screen).map((line) => line.trimEnd()),
      expectedRows.map((line) => line.trimEnd()),
      `lines at width ${width}`,
    )
  }
})

test('wrapped lines keep the style of each segment across the break', () => {
  const element = createElement('glyph-text')
  setStyle(element, {textWrap: 'wrap', layout: {width: 5}})
  appendChild(element, createText('aa bb'))
  const styled = createElement('glyph-virtual-text')
  setStyle(styled, {text: {color: RED}})
  appendChild(styled, createText('cc dd'))
  appendChild(element, styled)
  const painted = paint(root(box({}, element)), {width: 5, height: 4})
  const lines = layoutText(element, 5)
  assert.deepEqual(lines, ['aa', 'bbcc', 'dd'])
  assert.equal(painted.rects.get(element)?.height, lines.length)
  // 'aa bb' is default; the red segment 'cc dd' keeps its color across the break.
  for (const x of [0, 1]) assert.deepEqual(cell(painted, x, 1).style, defaultStyle(), `x=${x}`)
  for (const x of [2, 3]) assert.deepEqual(cell(painted, x, 1).style, {...defaultStyle(), fg: RED}, `x=${x}`)
  assert.deepEqual(cell(painted, 0, 2).style, {...defaultStyle(), fg: RED})
  assert.deepEqual(cell(painted, 1, 2).style, {...defaultStyle(), fg: RED})
})

test('newlines and tabs paint as layoutText lays them out', () => {
  const element = text('one\ntwo\tz', {layout: {width: 12}})
  const app = root(box({}, element))
  const painted = paint(app, {width: 12, height: 10})
  const expected = layoutText(element, 12)
  assert.deepEqual(expected, ['one', 'two     z'])
  assert.equal(painted.rects.get(element)?.height, 2)
  assert.equal(textOf(painted.screen)[0]?.trimEnd(), 'one')
  assert.equal(textOf(painted.screen)[1]?.trimEnd(), 'two     z')
})

test('CRLF paints as a newline and a lone CR is dropped', () => {
  const crlf = paint(root(box({layout: {alignItems: 'flex-start'}}, text('a\r\nb', {layout: {width: 5}}))), {width: 5, height: 2})
  assert.equal(textOf(crlf.screen)[0]?.trimEnd(), 'a')
  assert.equal(textOf(crlf.screen)[1]?.trimEnd(), 'b')
  const lone = paint(root(box({layout: {alignItems: 'flex-start'}}, text('a\rb', {layout: {width: 5}}))), {width: 5, height: 1})
  assert.equal(textOf(lone.screen)[0]?.trimEnd(), 'ab')
})

test('a grapheme split across segments paints whole with the first segment style', () => {
  const element = createElement('glyph-text')
  setStyle(element, {layout: {width: 5}})
  appendChild(element, createText('e'))
  const styled = createElement('glyph-virtual-text')
  setStyle(styled, {text: {color: RED}})
  appendChild(styled, createText('\u0301x'))
  appendChild(element, styled)
  const painted = paint(root(box({}, element)), {width: 5, height: 1})
  assert.equal(cell(painted, 0, 0).text, 'e\u0301')
  assert.deepEqual(cell(painted, 0, 0).style, defaultStyle())
  assert.equal(cell(painted, 1, 0).text, 'x')
  assert.deepEqual(cell(painted, 1, 0).style, {...defaultStyle(), fg: RED})
})

test('C0 controls other than tab and newline are dropped from painted text', () => {
  const painted = paint(root(box({layout: {alignItems: 'flex-start'}}, text('a\u0007\u007f\u0085b', {layout: {width: 5}}))), {width: 5, height: 1})
  assert.equal(textOf(painted.screen)[0]?.trimEnd(), 'ab')
})

test('a tab followed by an extend, ZWJ or variation selector paints as one merged cluster', () => {
  for (const mark of ['\u0301', '\u200d', '\ufe0f']) {
    const content = `a\t${mark}b`
    const element = text(content, {layout: {width: 10}})
    const painted = paint(root(box({}, element)), {width: 10, height: 1})
    const expected = layoutText(element, 10)
    assert.deepEqual(expected, [`a${' '.repeat(7)}${mark}b`], JSON.stringify(mark))
    assert.equal(row(painted, 0).trimEnd(), expected[0], JSON.stringify(mark))
    assert.equal(cell(painted, 0, 0).text, 'a')
    assert.equal(cell(painted, 7, 0).text, ` ${mark}`)
    assert.equal(cell(painted, 8, 0).text, 'b')
  }
})

test('tab expansion spaces take the style of the segment owning the tab', () => {
  const first = createElement('glyph-text')
  setStyle(first, {layout: {width: 10}})
  appendChild(first, createText('a\t'))
  const redB = createElement('glyph-virtual-text')
  setStyle(redB, {text: {color: RED}})
  appendChild(redB, createText('b'))
  appendChild(first, redB)
  const paintedFirst = paint(root(box({}, first)), {width: 10, height: 1})
  assert.equal(row(paintedFirst, 0).trimEnd(), `a${' '.repeat(7)}b`)
  for (let x = 1; x <= 7; x++) assert.deepEqual(cell(paintedFirst, x, 0).style, defaultStyle(), `first x=${x}`)
  assert.deepEqual(cell(paintedFirst, 8, 0).style, {...defaultStyle(), fg: RED})

  const second = createElement('glyph-text')
  setStyle(second, {layout: {width: 10}})
  appendChild(second, createText('a'))
  const redTab = createElement('glyph-virtual-text')
  setStyle(redTab, {text: {color: RED}})
  appendChild(redTab, createText('\tb'))
  appendChild(second, redTab)
  const paintedSecond = paint(root(box({}, second)), {width: 10, height: 1})
  assert.equal(row(paintedSecond, 0).trimEnd(), `a${' '.repeat(7)}b`)
  assert.deepEqual(cell(paintedSecond, 0, 0).style, defaultStyle())
  for (let x = 1; x <= 8; x++) {
    assert.deepEqual(cell(paintedSecond, x, 0).style, {...defaultStyle(), fg: RED}, `second x=${x}`)
  }
})

test('CRLF followed by a tab paints the same rows as layoutText in truncate-end and wrap modes', () => {
  const truncated = text('ab\r\n\tc', {textWrap: 'truncate-end', layout: {width: 9}})
  const paintedTruncated = paint(root(box({}, truncated)), {width: 9, height: 2})
  const expectedTruncated = layoutText(truncated, 9)
  assert.deepEqual(expectedTruncated, ['ab\r', `${' '.repeat(6)}…`])
  assert.deepEqual(
    textOf(paintedTruncated.screen).map((line) => line.trimEnd()),
    expectedTruncated.map((line) => line.trimEnd()),
  )

  const wrapped = text('ab\r\n\tc', {layout: {width: 4}})
  const paintedWrapped = paint(root(box({}, wrapped)), {width: 4, height: 2})
  const expectedWrapped = layoutText(wrapped, 4)
  assert.deepEqual(expectedWrapped, ['ab\r', 'c'])
  assert.deepEqual(
    textOf(paintedWrapped.screen).map((line) => line.trimEnd()),
    expectedWrapped.map((line) => line.trimEnd()),
  )
})

test('a zero-width cluster after a dropped control attaches to the previous cell instead of vanishing', () => {
  const only = createElement('glyph-text')
  setStyle(only, {layout: {width: 5}})
  appendChild(only, createText('e'))
  const redMark = createElement('glyph-virtual-text')
  setStyle(redMark, {text: {color: RED}})
  appendChild(redMark, createText('\u0007\u0301'))
  appendChild(only, redMark)
  const paintedOnly = paint(root(box({}, only)), {width: 5, height: 1})
  assert.equal(cell(paintedOnly, 0, 0).text, 'e\u0301')
  assert.deepEqual(cell(paintedOnly, 0, 0).style, defaultStyle())

  const followed = createElement('glyph-text')
  setStyle(followed, {layout: {width: 5}})
  appendChild(followed, createText('a'))
  const redRest = createElement('glyph-virtual-text')
  setStyle(redRest, {text: {color: RED}})
  appendChild(redRest, createText('\u0007\u0301b'))
  appendChild(followed, redRest)
  const paintedFollowed = paint(root(box({}, followed)), {width: 5, height: 1})
  assert.equal(cell(paintedFollowed, 0, 0).text, 'a\u0301')
  assert.deepEqual(cell(paintedFollowed, 0, 0).style, defaultStyle())
  assert.equal(cell(paintedFollowed, 1, 0).text, 'b')
  assert.deepEqual(cell(paintedFollowed, 1, 0).style, {...defaultStyle(), fg: RED})
})

function truncationCase(mode: TextWrapMode, width: number, content: string): Painted {
  const element = text(content, {textWrap: mode, layout: {width}})
  return paint(root(box({}, element)), {width, height: 2})
}

test('truncate and truncate-end keep the start and style the ellipsis with the last kept cluster', () => {
  for (const mode of ['truncate', 'truncate-end'] as const) {
    const element = createElement('glyph-text')
    setStyle(element, {textWrap: mode, layout: {width: 6}})
    appendChild(element, createText('abc'))
    const styled = createElement('glyph-virtual-text')
    setStyle(styled, {text: {color: RED}})
    appendChild(styled, createText('defgh'))
    appendChild(element, styled)
    const painted = paint(root(box({}, element)), {width: 6, height: 1})
    assert.equal(row(painted, 0), 'abcde…', mode)
    assert.deepEqual(cell(painted, 3, 0).style, {...defaultStyle(), fg: RED})
    assert.deepEqual(cell(painted, 5, 0).style, {...defaultStyle(), fg: RED})
    assert.equal(cell(painted, 5, 0).text, '…')
  }
})

test('truncate-start keeps the end and styles the ellipsis with the first kept cluster', () => {
  const element = createElement('glyph-text')
  setStyle(element, {textWrap: 'truncate-start', layout: {width: 6}})
  const styled = createElement('glyph-virtual-text')
  setStyle(styled, {text: {color: RED}})
  appendChild(styled, createText('efghij'))
  appendChild(element, createText('abcd'))
  appendChild(element, styled)
  const painted = paint(root(box({}, element)), {width: 6, height: 1})
  // Content is 'abcdefghij'; the kept suffix is 'fghij' (all red), and the
  // ellipsis borrows the style of the first kept cluster.
  assert.equal(row(painted, 0), '…fghij')
  assert.equal(cell(painted, 0, 0).text, '…')
  for (const x of [0, 1, 2, 3, 4, 5]) {
    assert.deepEqual(cell(painted, x, 0).style, {...defaultStyle(), fg: RED}, `x=${x}`)
  }
})

test('truncate-middle keeps both ends and styles the ellipsis with the prefix last cluster', () => {
  const element = createElement('glyph-text')
  setStyle(element, {textWrap: 'truncate-middle', layout: {width: 6}})
  appendChild(element, createText('ab'))
  const styled = createElement('glyph-virtual-text')
  setStyle(styled, {text: {color: RED}})
  appendChild(styled, createText('cdefg'))
  appendChild(element, styled)
  const painted = paint(root(box({}, element)), {width: 6, height: 1})
  // Content is 'abcdefg': left budget 3 ('abc'), ellipsis, right budget 2 ('fg').
  assert.equal(row(painted, 0), 'abc…fg')
  assert.deepEqual(cell(painted, 0, 0).style, defaultStyle())
  assert.deepEqual(cell(painted, 1, 0).style, defaultStyle())
  for (const x of [2, 3, 4, 5]) {
    assert.deepEqual(cell(painted, x, 0).style, {...defaultStyle(), fg: RED}, `x=${x}`)
  }
})

test('truncation with wide clusters and a width of 1 matches layoutText without throwing', () => {
  const element = text('你好世界', {textWrap: 'truncate-middle', layout: {width: 6}})
  const wide = paint(root(box({}, element)), {width: 6, height: 1})
  const expected = layoutText(element, 6).join('')
  assert.equal(expected, '你…界')
  let paintedText = ''
  for (let x = 0; x < 6; x++) {
    const c = cell(wide, x, 0)
    if (c.width !== 0) paintedText += c.text
  }
  assert.equal(paintedText.trimEnd(), expected)
  const narrow = truncationCase('truncate-end', 1, 'abcdef')
  assert.equal(cell(narrow, 0, 0).text, '…')
  assert.equal(cell(narrow, 0, 0).width, 1)
})

test('a text element whose content box is zero wide paints no text and leaves the border intact', () => {
  const element = text('ab', {layout: {width: 2}, border: 'single'})
  const painted = paint(root(box({}, element)), {width: 4, height: 4})
  assert.equal(painted.rects.get(element)?.height, 3)
  assert.equal(row(painted, 0), '┌┐  ')
  assert.equal(row(painted, 1), '││  ')
  assert.equal(row(painted, 2), '└┘  ')
})

test('painted lines are clipped to the content box height', () => {
  const element = text('aa bb cc', {layout: {width: 2, height: 1}})
  const painted = paint(root(box({}, element)), {width: 4, height: 3})
  assert.equal(row(painted, 0), 'aa  ')
  assert.equal(row(painted, 1), '    ')
  assert.equal(row(painted, 2), '    ')
})

test('a wide cluster that would cross the content right edge ends the line unpainted', () => {
  const element = text('你', {layout: {width: 1}})
  const painted = paint(root(box({}, element)), {width: 2, height: 1})
  assert.equal(row(painted, 0), '  ')
})

test('text glyphs inherit the element background instead of resetting it to default', () => {
  const element = text('ab', {backgroundColor: GREEN, layout: {width: 4}})
  const painted = paint(root(box({layout: {alignItems: 'flex-start'}}, element)), {width: 4, height: 1})
  for (let x = 0; x < 4; x++) assert.deepEqual(cell(painted, x, 0).style.bg, GREEN, `x=${x}`)
})

test('text glyphs inherit an ancestor box background when the segment has none', () => {
  const element = text('ab', {layout: {width: 4}})
  const painted = paint(root(box({backgroundColor: RED}, element)), {width: 6, height: 1})
  assert.deepEqual(cell(painted, 0, 0).style.bg, RED)
  assert.deepEqual(cell(painted, 1, 0).style.bg, RED)
})

test('a segment background wins over the inherited box background', () => {
  const element = text('ab', {text: {backgroundColor: BLUE}, layout: {width: 4}})
  const painted = paint(root(box({backgroundColor: GREEN}, element)), {width: 6, height: 1})
  assert.deepEqual(cell(painted, 0, 0).style.bg, BLUE)
  assert.deepEqual(cell(painted, 1, 0).style.bg, BLUE)
})

test('truncate at width 1 after a newline paints only the ellipsis on row 0', () => {
  const element = text('\nabcdef', {textWrap: 'truncate-end', layout: {width: 1}})
  const painted = paint(root(box({}, element)), {width: 2, height: 2})
  assert.equal(cell(painted, 0, 0).text, '…')
  assert.equal(cell(painted, 0, 1).text, ' ')
  const wide = text('\nabcdef', {textWrap: 'truncate-end', layout: {width: 2}})
  const paintedWide = paint(root(box({}, wide)), {width: 2, height: 2})
  assert.equal(row(paintedWide, 0), '  ')
  assert.equal(row(paintedWide, 1), 'a…')
})

test('noSelect on a text element marks the painted text cells', () => {
  const element = text('ab', {noSelect: true, layout: {width: 5}})
  const painted = paint(root(box({}, element)), {width: 6, height: 2})
  // noSelect marks the text element's border-box rect (width 5), not just its glyphs.
  for (let x = 0; x < 5; x++) assert.equal(cell(painted, x, 0).noSelect, true, `x=${x}`)
  assert.equal(cell(painted, 5, 0).noSelect, false)
  assert.equal(cell(painted, 0, 1).noSelect, false)
})

test('a noSelect from-left-edge paragraph marks from column 0 to the text box right edge', () => {
  const element = text('ab\ncd', {noSelect: 'from-left-edge', layout: {width: 4, marginLeft: 2, marginTop: 1}})
  const painted = paint(root(box({}, element)), {width: 8, height: 4})
  for (let x = 0; x < 6; x++) {
    assert.equal(cell(painted, x, 1).noSelect, true, `row 1 x=${x}`)
    assert.equal(cell(painted, x, 2).noSelect, true, `row 2 x=${x}`)
  }
  assert.equal(cell(painted, 6, 1).noSelect, false)
  assert.equal(cell(painted, 0, 0).noSelect, false)
})
