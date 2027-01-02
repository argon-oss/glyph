/**
 * paint: layout boxes, backgrounds, borders and selection metadata.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  appendChild,
  createElement,
  createText,
  setStyle,
  type BorderStyle,
  type DOMElement,
  type ElementStyle,
} from '../../src/dom/index.ts'
import {paint, type Painted} from '../../src/frame/index.ts'
import {getCell, type Cell} from '../../src/screen/index.ts'
import {defaultStyle, type Color} from '../../src/termio/index.ts'
import {hitTest} from '../../src/input/index.ts'

const RED: Color = {type: 'named', name: 'red'}
const BLUE: Color = {type: 'named', name: 'blue'}
const GREEN: Color = {type: 'named', name: 'green'}

function box(style: ElementStyle = {}, ...children: DOMElement[]): DOMElement {
  const element = createElement('glyph-box')
  setStyle(element, style)
  for (const child of children) appendChild(element, child)
  return element
}

function textBox(content: string, style: ElementStyle = {}): DOMElement {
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

function rectOf(painted: Painted, element: DOMElement): {x: number; y: number; width: number; height: number} {
  const rect = painted.rects.get(element)
  assert.ok(rect !== undefined, 'element must have a painted rect')
  return rect
}

test('nested flex row/column with padding, margin and gap lands boxes at expected screen rects', () => {
  const second = box({layout: {width: 4, height: 2}})
  const third = box({layout: {width: 2, height: 2}})
  const inner = box({layout: {flexDirection: 'row', gap: 1}}, second, third)
  const top = box({layout: {padding: 1}}, inner)
  const bottom = box({layout: {marginLeft: 2, width: 5, height: 1}})
  const outer = box({layout: {flexDirection: 'column', padding: 1, gap: 1}}, top, bottom)
  const app = root(outer)
  const painted = paint(app, {width: 20, height: 12})
  assert.deepEqual(rectOf(painted, app), {x: 0, y: 0, width: 20, height: 12})
  assert.deepEqual(rectOf(painted, outer), {x: 0, y: 0, width: 20, height: 8})
  assert.deepEqual(rectOf(painted, top), {x: 1, y: 1, width: 18, height: 4})
  assert.deepEqual(rectOf(painted, second), {x: 2, y: 2, width: 4, height: 2})
  assert.deepEqual(rectOf(painted, third), {x: 7, y: 2, width: 2, height: 2})
  assert.deepEqual(rectOf(painted, bottom), {x: 3, y: 6, width: 5, height: 1})
  assert.equal(painted.rects.size, 7)
})

test('backgroundColor fills the border box before children paint over it', () => {
  const childBox = box({backgroundColor: BLUE, layout: {width: 3, height: 1}})
  const parent = box({backgroundColor: RED, layout: {padding: 1}}, childBox)
  const painted = paint(root(parent), {width: 8, height: 4})
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 8; x++) {
      if (y === 1 && x >= 1 && x <= 3) continue
      assert.deepEqual(cell(painted, x, y).style.bg, RED, `bg of (${x}, ${y})`)
    }
  }
  // The child's background covers the parent's inside the child's border box.
  for (let x = 1; x <= 3; x++) assert.deepEqual(cell(painted, x, 1).style.bg, BLUE)
  // Outside the parent's border box the viewport stays empty.
  assert.deepEqual(cell(painted, 0, 3).style.bg, defaultStyle().bg)
})

test('every border style draws its exact corner and edge glyphs', () => {
  const cases: readonly (readonly [BorderStyle, string[]])[] = [
    ['single', ['┌──┐', '│  │', '│  │', '└──┘']],
    ['double', ['╔══╗', '║  ║', '║  ║', '╚══╝']],
    ['round', ['╭──╮', '│  │', '│  │', '╰──╯']],
    ['bold', ['┏━━┓', '┃  ┃', '┃  ┃', '┗━━┛']],
    ['singleDouble', ['╒══╕', '│  │', '│  │', '╘══╛']],
    ['doubleSingle', ['╓──╖', '║  ║', '║  ║', '╙──╜']],
    ['classic', ['+--+', '|  |', '|  |', '+--+']],
    ['arrow', ['↘──↙', '│  │', '│  │', '↗──↖']],
    ['dashed', [' ╌╌ ', '╎  ╎', '╎  ╎', ' ╌╌ ']],
  ]
  for (const [border, rows] of cases) {
    const app = root(box({border, layout: {width: 4, height: 4, position: 'absolute', top: 0, left: 0}}))
    const painted = paint(app, {width: 4, height: 4})
    assert.deepEqual([0, 1, 2, 3].map((y) => row(painted, y)), rows, String(border))
  }
})

test('borderSides disables a side: no glyph is painted there and no corner is drawn for it', () => {
  const app = root(
    box({
      border: 'single',
      borderSides: {left: false, right: false},
      layout: {width: 5, height: 3, position: 'absolute', top: 0, left: 0},
    }),
  )
  const painted = paint(app, {width: 5, height: 3})
  assert.deepEqual([0, 1, 2].map((y) => row(painted, y)), ['─────', '     ', '─────'])
})

test('borderSides with only top disabled keeps the vertical sides and bottom corners', () => {
  const app = root(
    box({
      border: 'round',
      borderSides: {top: false},
      layout: {width: 4, height: 3, position: 'absolute', top: 0, left: 0},
    }),
  )
  const painted = paint(app, {width: 4, height: 3})
  assert.deepEqual([0, 1, 2].map((y) => row(painted, y)), ['│  │', '│  │', '╰──╯'])
})

test('borderColor, borderColors, borderDim and backgroundColor reach the border cell style', () => {
  const boxElement = box({
    border: 'single',
    borderColor: RED,
    borderColors: {bottom: BLUE},
    borderDim: true,
    backgroundColor: GREEN,
    layout: {width: 4, height: 3, position: 'absolute', top: 0, left: 0},
  })
  const painted = paint(root(boxElement), {width: 4, height: 3})
  const top = cell(painted, 1, 0)
  const bottom = cell(painted, 1, 2)
  const right = cell(painted, 3, 1)
  assert.deepEqual(top.style, {...defaultStyle(), fg: RED, bg: GREEN, dim: true})
  assert.deepEqual(bottom.style, {...defaultStyle(), fg: BLUE, bg: GREEN, dim: true})
  assert.deepEqual(right.style, {...defaultStyle(), fg: RED, bg: GREEN, dim: true})
})

test('absent borderColor and borderDim use the default foreground and dim off', () => {
  const boxElement = box({
    border: 'single',
    layout: {width: 4, height: 3, position: 'absolute', top: 0, left: 0},
  })
  const painted = paint(root(boxElement), {width: 4, height: 3})
  assert.deepEqual(cell(painted, 0, 0).style, defaultStyle())
})

test('borderText at start, center and end replaces the border line between the corners', () => {
  const line = (align: 'start' | 'center' | 'end', offset?: number): string => {
    const borderText: NonNullable<ElementStyle['borderText']> = {
      text: 'hi',
      align,
      ...(offset === undefined ? {} : {offset}),
    }
    const boxElement = box({
      border: 'single',
      borderText,
      layout: {width: 10, height: 3, position: 'absolute', top: 0, left: 0},
    })
    return row(paint(root(boxElement), {width: 10, height: 3}), 0)
  }
  assert.equal(line('start'), '┌hi──────┐')
  assert.equal(line('start', 2), '┌──hi────┐')
  assert.equal(line('center'), '┌───hi───┐')
  assert.equal(line('end'), '┌──────hi┐')
  assert.equal(line('end', 1), '┌─────hi─┐')
})

test('borderText picks the bottom line, its own color and dim', () => {
  const boxElement = box({
    border: 'single',
    borderColor: RED,
    borderText: {text: 'ok', position: 'bottom', align: 'start', color: BLUE, dim: true},
    layout: {width: 8, height: 3, position: 'absolute', top: 0, left: 0},
  })
  const painted = paint(root(boxElement), {width: 8, height: 3})
  assert.equal(row(painted, 2), '└ok────┘')
  assert.equal(row(painted, 0), '┌──────┐')
  assert.deepEqual(cell(painted, 1, 2).style, {...defaultStyle(), fg: BLUE, dim: true})
  assert.deepEqual(cell(painted, 0, 2).style, {...defaultStyle(), fg: RED})
})

test('borderText strips control characters before painting', () => {
  const boxElement = box({
    border: 'single',
    borderText: {text: 'a\tb\u0007', align: 'start'},
    layout: {width: 8, height: 3, position: 'absolute', top: 0, left: 0},
  })
  const painted = paint(root(boxElement), {width: 8, height: 3})
  assert.equal(row(painted, 0), '┌ab────┐')
})

test('borderText wider than the box clamps without a gap and never overwrites a corner', () => {
  const narrow = box({
    border: 'single',
    borderText: {text: 'abcdefgh', align: 'start'},
    layout: {width: 6, height: 3, position: 'absolute', top: 0, left: 0},
  })
  assert.equal(row(paint(root(narrow), {width: 6, height: 3}), 0), '┌abcd┐')
  const wide = box({
    border: 'single',
    borderText: {text: '你好吗', align: 'center'},
    layout: {width: 6, height: 3, position: 'absolute', top: 0, left: 0},
  })
  // Two wide clusters fit the four inner columns; the third would cross the corner.
  const paintedWide = paint(root(wide), {width: 6, height: 3})
  assert.equal(cell(paintedWide, 0, 0).text, '┌')
  assert.equal(cell(paintedWide, 1, 0).text, '你')
  assert.equal(cell(paintedWide, 1, 0).width, 2)
  assert.equal(cell(paintedWide, 3, 0).text, '好')
  assert.equal(cell(paintedWide, 3, 0).width, 2)
  assert.equal(cell(paintedWide, 5, 0).text, '┐')
})

test('a fractional borderText offset is floored before painting', () => {
  const boxElement = box({
    border: 'single',
    borderText: {text: 'ab', offset: 0.5, align: 'start'},
    layout: {width: 10, height: 3, position: 'absolute', top: 0, left: 0},
  })
  const painted = paint(root(boxElement), {width: 10, height: 3})
  assert.equal(row(painted, 0), '┌ab──────┐')
})

test('a non-finite borderText offset set directly on the DOM paints at the start instead of vanishing', () => {
  for (const offset of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    const boxElement = box({
      border: 'single',
      borderText: {text: 'ab', offset, align: 'start'},
      layout: {width: 10, height: 3, position: 'absolute', top: 0, left: 0},
    })
    const painted = paint(root(boxElement), {width: 10, height: 3})
    assert.equal(row(painted, 0), '┌ab──────┐', `offset ${offset}`)
  }
})

test('a 1-wide box with only the right side enabled draws the right glyphs', () => {
  const rightOnly = box({
    border: 'single',
    borderSides: {left: false},
    layout: {width: 1, height: 3, position: 'absolute', top: 0, left: 0},
  })
  assert.deepEqual([0, 1, 2].map((y) => row(paint(root(rightOnly), {width: 1, height: 3}), y)), ['┐', '│', '┘'])
  const both = box({border: 'single', layout: {width: 1, height: 3, position: 'absolute', top: 0, left: 0}})
  assert.deepEqual([0, 1, 2].map((y) => row(paint(root(both), {width: 1, height: 3}), y)), ['┌', '│', '└'])
  const leftOnly = box({
    border: 'single',
    borderSides: {right: false},
    layout: {width: 1, height: 3, position: 'absolute', top: 0, left: 0},
  })
  assert.deepEqual([0, 1, 2].map((y) => row(paint(root(leftOnly), {width: 1, height: 3}), y)), ['┌', '│', '└'])
})

test('border glyphs carry the effective background, inherited from an ancestor box', () => {
  const own = box({
    border: 'single',
    backgroundColor: RED,
    layout: {width: 4, height: 3, position: 'absolute', top: 0, left: 0},
  })
  const paintedOwn = paint(root(own), {width: 4, height: 3})
  assert.deepEqual(cell(paintedOwn, 0, 0).style.bg, RED)
  assert.deepEqual(cell(paintedOwn, 3, 1).style.bg, RED)
  const inner = box({
    border: 'single',
    layout: {width: 4, height: 3, position: 'absolute', top: 0, left: 0},
  })
  const painted = paint(root(box({backgroundColor: RED}, inner)), {width: 4, height: 3})
  assert.deepEqual(cell(painted, 0, 0).style.bg, RED)
  assert.deepEqual(cell(painted, 0, 1).style.bg, RED)
  assert.deepEqual(cell(painted, 3, 2).style.bg, RED)
})

test('a border box smaller than its ring paints only what fits without throwing', () => {
  const tall = box({border: 'single', layout: {width: 3, height: 1, position: 'absolute', top: 0, left: 0}})
  assert.equal(row(paint(root(tall), {width: 3, height: 1}), 0), '┌─┐')
  const one = box({border: 'single', layout: {width: 1, height: 1, position: 'absolute', top: 0, left: 0}})
  assert.equal(row(paint(root(one), {width: 1, height: 1}), 0), '┌')
})

test('noSelect true and from-left-edge mark border-box cells; plain elements stay selectable', () => {
  const plain = box({layout: {width: 2, height: 1}})
  const marked = box({noSelect: true, layout: {width: 3, height: 2}})
  const partial = box({noSelect: 'from-left-edge', layout: {marginLeft: 4, width: 2, height: 1}})
  const container = box({layout: {flexDirection: 'column', alignItems: 'flex-start'}}, plain, marked, partial)
  const painted = paint(root(container), {width: 8, height: 5})
  for (let y = 1; y < 3; y++) {
    for (let x = 0; x < 3; x++) assert.equal(cell(painted, x, y).noSelect, true, `marked (${x}, ${y})`)
  }
  for (let x = 0; x < 8; x++) {
    const expected = x < 6
    assert.equal(cell(painted, x, 3).noSelect, expected, `from-left-edge at x=${x}`)
    assert.equal(cell(painted, x, 4).noSelect, false, `below at x=${x}`)
  }
  assert.equal(cell(painted, 3, 0).noSelect, false)
})

test('later sibling overpaints an earlier one', () => {
  const first = box(
    {backgroundColor: RED, layout: {position: 'absolute', top: 0, left: 0, width: 4, height: 2}},
  )
  const second = box(
    {border: 'single', layout: {position: 'absolute', top: 0, left: 2, width: 4, height: 2}},
  )
  const painted = paint(root(first, second), {width: 6, height: 2})
  assert.equal(row(painted, 0), '  ┌──┐')
  assert.equal(row(painted, 1), '  └──┘')
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5].map((x) => cell(painted, x, 1).style.bg),
    [RED, RED, defaultStyle().bg, defaultStyle().bg, defaultStyle().bg, defaultStyle().bg],
  )
  // The later box's border paints over the earlier background with border style.
  assert.deepEqual(cell(painted, 2, 0).style.bg, defaultStyle().bg)
})

test('content outside the viewport is clipped without throwing', () => {
  const app = root(
    box({backgroundColor: RED, layout: {position: 'absolute', top: 1, left: 3, width: 10, height: 1}}),
    box({backgroundColor: BLUE, layout: {position: 'absolute', top: 5, left: 0, width: 4, height: 2}}),
  )
  const painted = paint(app, {width: 4, height: 2})
  assert.equal(painted.screen.width, 4)
  assert.equal(painted.screen.height, 2)
  assert.deepEqual(cell(painted, 3, 1).style.bg, RED)
  assert.deepEqual(cell(painted, 0, 1).style.bg, defaultStyle().bg)
  assert.deepEqual(cell(painted, 0, 0).style.bg, defaultStyle().bg)
})

test('display none skips the subtree entirely, including its rect and painting', () => {
  const hiddenChild = box({backgroundColor: RED, layout: {width: 2, height: 1}})
  const hidden = box({layout: {display: 'none'}}, hiddenChild)
  const painted = paint(root(hidden, box({backgroundColor: BLUE, layout: {width: 2, height: 1}})), {width: 6, height: 2})
  assert.equal(painted.rects.has(hidden), false)
  assert.equal(painted.rects.has(hiddenChild), false)
  assert.deepEqual(cell(painted, 0, 0).style.bg, BLUE)
  assert.deepEqual(cell(painted, 3, 0).style.bg, defaultStyle().bg)
})

test('invalid root or viewport throws the specified error type before painting', () => {
  assert.throws(() => paint(createElement('glyph-box'), {width: 4, height: 2}), TypeError)
  const withoutLayout: DOMElement = {...createElement('glyph-root'), layout: null}
  assert.throws(() => paint(withoutLayout, {width: 4, height: 2}), TypeError)
  const app = root()
  for (const viewport of [
    {width: -1, height: 2},
    {width: 2, height: -1},
    {width: 1.5, height: 2},
    {width: 2, height: 1.5},
    {width: Number.NaN, height: 2},
    {width: 2, height: Number.POSITIVE_INFINITY},
  ]) {
    assert.throws(() => paint(app, viewport), RangeError, JSON.stringify(viewport))
  }
})

test('cursor defaults to hidden at the origin and is passed through unchanged', () => {
  const app = root(box({layout: {width: 1, height: 1}}))
  assert.deepEqual(paint(app, {width: 3, height: 2}).cursor, {x: 0, y: 0, visible: false})
  const cursor = {x: 99, y: -4, visible: true}
  const passed = paint(app, {width: 3, height: 2}, cursor)
  assert.equal(passed.cursor, cursor)
})

test('paint is pure: repeated paints produce identical screens and leave the tree untouched', () => {
  const app = root(
    box(
      {border: 'single', backgroundColor: RED, layout: {padding: 1}},
      box({backgroundColor: BLUE, layout: {width: 2, height: 1}}),
    ),
  )
  const first = paint(app, {width: 8, height: 4})
  const second = paint(app, {width: 8, height: 4})
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 8; x++) {
      assert.deepEqual(cell(first, x, y), cell(second, x, y))
    }
  }
  assert.equal(app.dirty, true)
})

test('overflow hidden clips text and descendants to the padding box', () => {
  const innerText = textBox('aaaaaa', {layout: {width: 6, height: 1}})
  const clipper = box({border: 'single', layout: {width: 4, height: 3, overflow: 'hidden'}}, innerText)
  const sibling = box({layout: {width: 5, height: 1}}, textBox('AFTER'))
  const painted = paint(root(box({layout: {width: 6, flexDirection: 'column'}}, clipper, sibling)), {width: 6, height: 6})
  assert.equal(row(painted, 0).trimEnd(), '\u250c\u2500\u2500\u2510')
  assert.equal(row(painted, 1).trimEnd(), '\u2502aa\u2502')
  assert.equal(row(painted, 2).trimEnd(), '\u2514\u2500\u2500\u2518')
  assert.equal(row(painted, 3), 'AFTER ')
  // The clipped child's rect is intersected with the clip (padding box 2x1).
  assert.deepEqual(rectOf(painted, innerText), {x: 1, y: 1, width: 2, height: 1})
})

test('overflow hidden clips wide clusters whole at the edge and leaves outside cells untouched', () => {
  // Padding box is columns 1..2 (width 2): 'a' fits at 1, the wide cluster
  // needs columns 2..3 and would straddle the right edge, so it is dropped
  // whole and the write ends there; columns outside the clip stay blank.
  const clipped = box({layout: {width: 3, height: 1, overflow: 'hidden', paddingLeft: 1}}, textBox('a\u4e2db\u4e2d', {layout: {width: 6, height: 1}}))
  const painted = paint(root(clipped), {width: 6, height: 1})
  assert.equal(row(painted, 0), ' a    ')
  assert.equal(cell(painted, 2, 0).text, ' ')
  // A wide cluster that fits inside the clip is painted intact.
  const fitting = box({layout: {width: 4, height: 1, overflow: 'hidden', paddingLeft: 1}}, textBox('a\u4e2d', {layout: {width: 6, height: 1}}))
  const inside = paint(root(fitting), {width: 6, height: 1})
  assert.equal(row(inside, 0).trimEnd(), ' a\u4e2d')
  assert.equal(cell(inside, 2, 0).text, '\u4e2d')
  assert.equal(cell(inside, 2, 0).width, 2)
})

test('overflow hidden fully clips a child outside the window: no paint, no rect', () => {
  const insideChild = box({backgroundColor: GREEN, layout: {width: 2, height: 1}})
  const belowWindow = box({backgroundColor: BLUE, layout: {position: 'absolute', top: 5, left: 0, width: 2, height: 1}})
  const clipper = box({layout: {width: 4, height: 2, overflow: 'hidden'}}, insideChild, belowWindow)
  const painted = paint(root(clipper), {width: 6, height: 3})
  assert.equal(painted.rects.has(insideChild), true)
  assert.equal(painted.rects.has(belowWindow), false)
  assert.deepEqual(cell(painted, 0, 0).style.bg, GREEN)
  assert.deepEqual(cell(painted, 3, 0).style.bg, defaultStyle().bg)
})

test('overflow hidden truncates a clipped border from the real rect, never redrawing it at the clip edge', () => {
  // Clipper height 2 at rows 0..1; a 4x4 bordered child sits at absolute
  // top=-1, so its top row is above the clip and only the middle rows show.
  const child = box({border: 'single', layout: {width: 4, height: 4, position: 'absolute', top: -1, left: 0}}, textBox('hi', {layout: {width: 2, height: 1}}))
  const clipper = box({layout: {width: 4, height: 2, overflow: 'hidden'}}, child)
  const painted = paint(root(clipper), {width: 6, height: 5})
  assert.equal(row(painted, 0), '\u2502hi\u2502  ')
  assert.equal(row(painted, 1), '\u2502  \u2502  ')
  // The remaining cells stay blank: no bottom border leaks into row 2.
  assert.equal(row(painted, 2), '      ')
})

test('overflow hidden cuts the bottom side of a clipped border at the clip edge', () => {
  // Clipper height 2 at rows 0..1; a 4x3 bordered child at top=0 shows its
  // top line and one middle row; the bottom line lies outside the clip.
  const child = box({border: 'single', layout: {width: 4, height: 3, position: 'absolute', top: 0, left: 0}})
  const clipper = box({layout: {width: 6, height: 2, overflow: 'hidden'}}, child)
  const painted = paint(root(clipper), {width: 6, height: 3})
  assert.equal(row(painted, 0), '\u250c\u2500\u2500\u2510  ')
  assert.equal(row(painted, 1), '\u2502  \u2502  ')
  assert.equal(row(painted, 2), '      ')
})

test('overflow hidden clips left and right border sides independently', () => {
  // Clipper is columns 0..2. A 4x3 bordered child starts at column -1, so its
  // left side and left corners lie outside the clip while its right side
  // (column 2) stays; the top line begins with the edge glyph, not a corner.
  const child = box({border: 'single', layout: {width: 4, height: 3, position: 'absolute', top: 0, left: -1}})
  const leftClipper = box({layout: {width: 3, height: 3, overflow: 'hidden'}}, child)
  const leftPainted = paint(root(leftClipper), {width: 6, height: 3})
  assert.equal(row(leftPainted, 0), '\u2500\u2500\u2510   ')
  assert.equal(row(leftPainted, 1), '  \u2502   ')
  assert.equal(row(leftPainted, 2), '\u2500\u2500\u2518   ')

  // Clipper is columns 0..1; the 4-wide child's right side and right corners
  // lie outside, so the top line is just the edge glyphs.
  const rightClipper = box({layout: {width: 2, height: 3, overflow: 'hidden'}}, box({border: 'single', layout: {width: 4, height: 3, position: 'absolute', top: 0, left: 0}}))
  const rightPainted = paint(root(rightClipper), {width: 6, height: 3})
  assert.equal(row(rightPainted, 0), '\u250c\u2500    ')
  assert.equal(row(rightPainted, 1), '\u2502     ')
  assert.equal(row(rightPainted, 2), '\u2514\u2500    ')
})

test('overflow hidden keeps a corner only when both adjacent sides are inside the clip', () => {
  // Clipper is column 0 only: the left side and the left corners are inside,
  // the horizontal edges are cut after one cell.
  const child = box({border: 'single', layout: {width: 4, height: 3, position: 'absolute', top: 0, left: 0}})
  const clipper = box({layout: {width: 1, height: 3, overflow: 'hidden'}}, child)
  const painted = paint(root(clipper), {width: 4, height: 3})
  assert.equal(row(painted, 0), '\u250c   ')
  assert.equal(row(painted, 1), '\u2502   ')
  assert.equal(row(painted, 2), '\u2514   ')
})

test('a wide cluster straddling the left clip edge is dropped whole', () => {
  // The clipper's clip is its border box, columns 0..3 (padding is inside it).
  // The text box is positioned relative to the clipper's origin.
  const clippedRow = (content: string, left: number): Painted =>
    paint(root(box({layout: {width: 4, height: 1, overflow: 'hidden'}}, textBox(content, {layout: {width: 6, height: 1, position: 'absolute', top: 0, left}}))), {width: 5, height: 1})
  // left=-1: the wide cluster occupies columns -1..0 and straddles the left
  // clip edge at column 0, so it is dropped whole; the following 'b' paints
  // at column 1.
  const straddle = clippedRow('\u4e2db', -1)
  assert.equal(row(straddle, 0), ' b   ')
  assert.equal(cell(straddle, 0, 0).text, ' ')
  // left=0: the wide cluster occupies columns 0..1, fully inside the clip,
  // so it paints intact and 'b' follows at column 2.
  const inside = clippedRow('\u4e2db', 0)
  // Cell 1 is the trailing half of the wide cluster, reported as a blank.
  assert.equal(row(inside, 0), '\u4e2d b  ')
  assert.equal(cell(inside, 0, 0).text, '\u4e2d')
  assert.equal(cell(inside, 0, 0).width, 2)
  // left=-2: the wide cluster occupies columns -2..-1, wholly left of the
  // clip, so it is skipped and 'b' paints at column 0.
  const skipped = clippedRow('\u4e2db', -2)
  assert.equal(row(skipped, 0), 'b    ')
  // left=-6: the whole text is left of the clip; nothing paints.
  const outside = clippedRow('\u4e2db', -6)
  assert.equal(row(outside, 0), '     ')
})

function childAt(children: readonly DOMElement[], index: number): DOMElement {
  const child = children[index]
  assert.ok(child !== undefined)
  return child
}

function offsetColumn(offset: number): {readonly painted: Painted; readonly app: DOMElement; readonly container: DOMElement; readonly children: DOMElement[]} {
  const children: DOMElement[] = []
  for (let index = 0; index < 10; index++) {
    children.push(box({layout: {width: 5, height: 1}}, textBox(String(index), {layout: {width: 1, height: 1}})))
  }
  const container = box(
    {contentOffsetY: offset, layout: {width: 5, height: 4, overflow: 'hidden', flexDirection: 'column'}},
    ...children,
  )
  const app = root(container)
  return {painted: paint(app, {width: 5, height: 6}), app, container, children}
}

test('contentOffsetY shifts children up inside a fixed overflow clip and hit rects follow', () => {
  const {painted, app, container, children} = offsetColumn(3)
  assert.deepEqual([0, 1, 2, 3, 4].map((y) => row(painted, y).trimEnd()), ['3', '4', '5', '6', ''])
  // The container paints in place; shifted-out children have no rect.
  assert.deepEqual(rectOf(painted, container), {x: 0, y: 0, width: 5, height: 4})
  assert.equal(painted.rects.has(childAt(children, 0)), false)
  assert.equal(painted.rects.has(childAt(children, 2)), false)
  assert.equal(painted.rects.has(childAt(children, 7)), false)
  assert.deepEqual(rectOf(painted, childAt(children, 3)), {x: 0, y: 0, width: 5, height: 1})
  assert.deepEqual(rectOf(painted, childAt(children, 6)), {x: 0, y: 3, width: 5, height: 1})
  // A click on a visible row hits the shifted child, never a clipped one.
  assert.equal(hitTest(app, painted.rects, 2, 0), childAt(children, 3))
  assert.equal(hitTest(app, painted.rects, 2, 3), childAt(children, 6))
  // Below the container only the root is hit: no clipped child answers there.
  assert.equal(hitTest(app, painted.rects, 2, 4), app)
})

test('contentOffsetY negative shifts children down from the given row', () => {
  const {painted, children} = offsetColumn(-2)
  assert.deepEqual([0, 1, 2, 3, 4].map((y) => row(painted, y).trimEnd()), ['', '', '0', '1', ''])
  assert.deepEqual(rectOf(painted, childAt(children, 0)), {x: 0, y: 2, width: 5, height: 1})
  assert.deepEqual(rectOf(painted, childAt(children, 1)), {x: 0, y: 3, width: 5, height: 1})
  assert.equal(painted.rects.has(childAt(children, 2)), false)
})

test('contentOffsetY beyond the content height paints and rects no children', () => {
  const {painted, container, children} = offsetColumn(99)
  assert.deepEqual([0, 1, 2, 3].map((y) => row(painted, y).trimEnd()), ['', '', '', ''])
  assert.equal(painted.rects.has(container), true)
  for (const child of children) assert.equal(painted.rects.has(child), false)
})

test('contentOffsetY is floored and a non-finite direct value paints unshifted', () => {
  const floored = offsetColumn(3.9)
  assert.deepEqual([0, 1, 2, 3].map((y) => row(floored.painted, y).trimEnd()), ['3', '4', '5', '6'])
  for (const offset of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    const unshifted = offsetColumn(offset)
    assert.deepEqual([0, 1, 2, 3].map((y) => row(unshifted.painted, y).trimEnd()), ['0', '1', '2', '3'], `offset ${offset}`)
  }
})

test('contentOffsetY on a bordered overflow container clips shifted children to the padding box', () => {
  const children: DOMElement[] = []
  for (let index = 0; index < 6; index++) {
    children.push(box({layout: {width: 4, height: 1}}, textBox(String(index), {layout: {width: 1, height: 1}})))
  }
  const container = box(
    {border: 'single', contentOffsetY: 2, layout: {width: 6, height: 5, overflow: 'hidden', flexDirection: 'column'}},
    ...children,
  )
  const painted = paint(root(container), {width: 6, height: 5})
  assert.equal(row(painted, 0), '┌────┐')
  assert.equal(row(painted, 1), '│2   │')
  assert.equal(row(painted, 2), '│3   │')
  assert.equal(row(painted, 3), '│4   │')
  assert.equal(row(painted, 4), '└────┘')
  assert.equal(painted.rects.has(childAt(children, 0)), false)
  assert.deepEqual(rectOf(painted, childAt(children, 2)), {x: 1, y: 1, width: 4, height: 1})
})
