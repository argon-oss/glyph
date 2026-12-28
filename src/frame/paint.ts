/**
 * Painting: a laid-out DOM tree onto a fresh `Screen`.
 *
 * Invariants:
 * - `paint` is pure: the same tree and viewport produce the same screen,
 *   cursor and rects; the DOM is never mutated and nothing outside the
 *   viewport is written.
 * - `Painted.rects` records the absolute border-box rectangle of every
 *   painted element that owns a layout node; an element with `display: none`
 *   and its whole subtree are skipped.
 * - Painting follows document order: a box fills its background, draws its
 *   border, paints its children, then marks selection metadata, so later
 *   siblings overpaint earlier ones.
 */

import type {BorderSide, BorderStyle, BorderText, DOMElement, ElementStyle} from '../dom/index.ts'
import {LayoutEdge, type Edges, type Rectangle, type Size} from '../layout/index.ts'
import {createScreen, markNoSelect, setText, type Screen, type SetTextOptions} from '../screen/index.ts'
import {stringWidth} from '../text/index.ts'
import {defaultStyle, type Color, type TextStyle} from '../termio/index.ts'
import type {Cursor} from './model.ts'

export type Painted = {
  readonly screen: Screen
  /** The cursor argument, unchanged: `planFrame` clamps it. */
  readonly cursor: Cursor
  /** Border-box rects in screen coordinates, for hit testing. */
  readonly rects: ReadonlyMap<DOMElement, Rectangle>
}

const SEGMENTER = new Intl.Segmenter('en', {granularity: 'grapheme'})
const SPACE = ' '

type BorderGlyphs = {
  readonly topLeft: string
  readonly top: string
  readonly topRight: string
  readonly right: string
  readonly bottomRight: string
  readonly bottom: string
  readonly bottomLeft: string
  readonly left: string
}

/** Box-drawing glyphs for every border style, corners included. */
const BORDER_GLYPHS: Record<BorderStyle, BorderGlyphs> = {
  single: {topLeft: '┌', top: '─', topRight: '┐', right: '│', bottomRight: '┘', bottom: '─', bottomLeft: '└', left: '│'},
  double: {topLeft: '╔', top: '═', topRight: '╗', right: '║', bottomRight: '╝', bottom: '═', bottomLeft: '╚', left: '║'},
  round: {topLeft: '╭', top: '─', topRight: '╮', right: '│', bottomRight: '╯', bottom: '─', bottomLeft: '╰', left: '│'},
  bold: {topLeft: '┏', top: '━', topRight: '┓', right: '┃', bottomRight: '┛', bottom: '━', bottomLeft: '┗', left: '┃'},
  singleDouble: {topLeft: '╒', top: '═', topRight: '╕', right: '│', bottomRight: '╛', bottom: '═', bottomLeft: '╘', left: '│'},
  doubleSingle: {topLeft: '╓', top: '─', topRight: '╖', right: '║', bottomRight: '╜', bottom: '─', bottomLeft: '╙', left: '║'},
  classic: {topLeft: '+', top: '-', topRight: '+', right: '|', bottomRight: '+', bottom: '-', bottomLeft: '+', left: '|'},
  arrow: {topLeft: '↘', top: '─', topRight: '↙', right: '│', bottomRight: '↖', bottom: '─', bottomLeft: '↗', left: '│'},
  dashed: {topLeft: ' ', top: '╌', topRight: ' ', right: '╎', bottomRight: ' ', bottom: '╌', bottomLeft: ' ', left: '╎'},
}

type PaintContext = {
  readonly screen: Screen
  readonly rects: Map<DOMElement, Rectangle>
}

function validate(root: DOMElement, viewport: Size): void {
  if (root.nodeName !== 'glyph-root') {
    throw new TypeError(`paint: root must be a glyph-root element, got ${root.nodeName}`)
  }
  if (root.layout === null) {
    throw new TypeError('paint: root must have a layout node')
  }
  if (!Number.isInteger(viewport.width) || viewport.width < 0) {
    throw new RangeError('paint: viewport.width must be a non-negative integer')
  }
  if (!Number.isInteger(viewport.height) || viewport.height < 0) {
    throw new RangeError('paint: viewport.height must be a non-negative integer')
  }
}

/**
 * Paint a laid-out tree into a fresh screen of exactly the viewport size.
 * Layout is computed here so callers hand in the tree and the viewport only.
 */
export function paint(root: DOMElement, viewport: Size, cursor?: Cursor): Painted {
  validate(root, viewport)
  const layout = root.layout
  if (layout === null) throw new TypeError('paint: root must have a layout node')
  layout.calculateLayout(viewport.width, viewport.height)
  const screen = createScreen(viewport.width, viewport.height)
  const rects = new Map<DOMElement, Rectangle>()
  paintElement(root, 0, 0, {screen, rects})
  return {
    screen,
    cursor: cursor ?? {x: 0, y: 0, visible: false},
    rects,
  }
}

function computedBorder(element: DOMElement): Edges {
  const layout = element.layout
  if (layout === null) throw new Error(`paint: ${element.nodeName} has no layout node`)
  return {
    top: layout.getComputedBorder(LayoutEdge.Top),
    right: layout.getComputedBorder(LayoutEdge.Right),
    bottom: layout.getComputedBorder(LayoutEdge.Bottom),
    left: layout.getComputedBorder(LayoutEdge.Left),
  }
}

function computedPadding(element: DOMElement): Edges {
  const layout = element.layout
  if (layout === null) throw new Error(`paint: ${element.nodeName} has no layout node`)
  return {
    top: layout.getComputedPadding(LayoutEdge.Top),
    right: layout.getComputedPadding(LayoutEdge.Right),
    bottom: layout.getComputedPadding(LayoutEdge.Bottom),
    left: layout.getComputedPadding(LayoutEdge.Left),
  }
}

function backgroundStyle(color: Color): TextStyle {
  return {...defaultStyle(), bg: color}
}

/** Fill each row of `rect` with narrow spaces of `style`, clipped by `setText`. */
function fillRows(screen: Screen, rect: Rectangle, style: TextStyle): void {
  if (rect.width <= 0 || rect.height <= 0) return
  const blanks = SPACE.repeat(rect.width)
  for (let row = rect.y; row < rect.y + rect.height; row++) {
    setText(screen, rect.x, row, blanks, style)
  }
}

/** A side is drawn only when layout reserved it and the style did not disable it. */
function activeSides(style: ElementStyle, border: Edges): Record<BorderSide, boolean> {
  return {
    top: style.borderSides?.top !== false && border.top > 0,
    right: style.borderSides?.right !== false && border.right > 0,
    bottom: style.borderSides?.bottom !== false && border.bottom > 0,
    left: style.borderSides?.left !== false && border.left > 0,
  }
}

function sideTextStyle(style: ElementStyle, side: BorderSide): TextStyle {
  const base = defaultStyle()
  return {
    ...base,
    fg: style.borderColors?.[side] ?? style.borderColor ?? base.fg,
    bg: style.backgroundColor ?? base.bg,
    dim: style.borderDim === true,
  }
}

function borderTextStyle(borderText: BorderText, style: ElementStyle, side: BorderSide): TextStyle {
  const sideStyle = sideTextStyle(style, side)
  return {
    ...sideStyle,
    fg: borderText.color ?? sideStyle.fg,
    dim: borderText.dim ?? sideStyle.dim,
  }
}

/** Cut `text` to at most `columns` cells at grapheme boundaries. */
function cutToColumns(text: string, columns: number): string {
  let used = 0
  let cut = ''
  for (const {segment} of SEGMENTER.segment(text)) {
    const width = stringWidth(segment)
    if (used + width > columns) break
    cut += segment
    used += width
  }
  return cut
}

/** One horizontal border line: corners only where the adjacent side is drawn. */
function horizontalLine(
  width: number,
  glyphs: BorderGlyphs,
  sides: Record<BorderSide, boolean>,
  horizontal: 'top' | 'bottom',
): string {
  const leftCorner = horizontal === 'top' ? glyphs.topLeft : glyphs.bottomLeft
  const rightCorner = horizontal === 'top' ? glyphs.topRight : glyphs.bottomRight
  const edge = horizontal === 'top' ? glyphs.top : glyphs.bottom
  let line = ''
  for (let column = 0; column < width; column++) {
    const isLeft = column === 0 && sides.left
    const isRight = column === width - 1 && sides.right
    if (isLeft) line += leftCorner
    else if (isRight) line += rightCorner
    else line += edge
  }
  return line
}

/**
 * Draw `borderText` on its border line, between the corners. When the text is
 * wider than the space between corners it is clipped to that space so the
 * line has no gap and the corners are never overwritten.
 */
function paintBorderText(
  screen: Screen,
  rect: Rectangle,
  style: ElementStyle,
  sides: Record<BorderSide, boolean>,
  borderText: BorderText,
): void {
  const position = borderText.position ?? 'top'
  const insetLeft = sides.left ? 1 : 0
  const innerWidth = rect.width - insetLeft - (sides.right ? 1 : 0)
  if (innerWidth <= 0) return
  const row = position === 'top' ? rect.y : rect.y + rect.height - 1
  const lineStart = rect.x + insetLeft
  const textWidth = stringWidth(borderText.text)
  const align = borderText.align ?? 'center'
  const offset = borderText.offset ?? 0
  const text = textWidth > innerWidth ? cutToColumns(borderText.text, innerWidth) : borderText.text
  if (text === '') return
  let start: number
  if (textWidth > innerWidth) {
    start = 0
  } else {
    const raw = align === 'start'
      ? offset
      : align === 'end'
        ? innerWidth - textWidth - offset
        : Math.floor((innerWidth - textWidth) / 2)
    start = Math.max(0, Math.min(raw, innerWidth - textWidth))
  }
  setText(screen, lineStart + start, row, text, borderTextStyle(borderText, style, position))
}

function paintBorder(screen: Screen, element: DOMElement, rect: Rectangle): void {
  const style = element.style
  if (style.border === undefined) return
  if (rect.width <= 0 || rect.height <= 0) return
  const glyphs = BORDER_GLYPHS[style.border]
  const sides = activeSides(style, computedBorder(element))
  const topRow = sides.top ? rect.y : undefined
  const bottomRow = sides.bottom ? rect.y + rect.height - 1 : undefined
  const hasBottomLine = bottomRow !== undefined && bottomRow !== topRow
  if (topRow !== undefined) {
    setText(screen, rect.x, topRow, horizontalLine(rect.width, glyphs, sides, 'top'), sideTextStyle(style, 'top'))
  }
  if (hasBottomLine && bottomRow !== undefined) {
    setText(
      screen,
      rect.x,
      bottomRow,
      horizontalLine(rect.width, glyphs, sides, 'bottom'),
      sideTextStyle(style, 'bottom'),
    )
  }
  const rightX = rect.x + rect.width - 1
  const firstMiddle = sides.top ? rect.y + 1 : rect.y
  const lastMiddle = sides.bottom ? rect.y + rect.height - 1 : rect.y + rect.height
  for (let row = firstMiddle; row < lastMiddle; row++) {
    if (sides.left) setText(screen, rect.x, row, glyphs.left, sideTextStyle(style, 'left'))
    if (sides.right && rightX !== rect.x) setText(screen, rightX, row, glyphs.right, sideTextStyle(style, 'right'))
  }
  const borderText = style.borderText
  if (borderText === undefined) return
  const position = borderText.position ?? 'top'
  const painted = position === 'top' ? topRow !== undefined : hasBottomLine
  if (painted) paintBorderText(screen, rect, style, sides, borderText)
}

function paintElement(element: DOMElement, parentX: number, parentY: number, ctx: PaintContext): void {
  const layout = element.layout
  if (layout === null) return
  if (layout.getDisplay() === 'none') return
  const rect: Rectangle = {
    x: parentX + layout.getComputedLeft(),
    y: parentY + layout.getComputedTop(),
    width: layout.getComputedWidth(),
    height: layout.getComputedHeight(),
  }
  ctx.rects.set(element, rect)
  const style = element.style
  if (style.backgroundColor !== undefined) {
    fillRows(ctx.screen, rect, backgroundStyle(style.backgroundColor))
  }
  paintBorder(ctx.screen, element, rect)
  for (const child of element.children) {
    if (child.nodeName === '#text') continue
    paintElement(child, rect.x, rect.y, ctx)
  }
  const noSelect = style.noSelect
  if (noSelect === true || noSelect === 'from-left-edge') {
    markNoSelect(ctx.screen, rect, noSelect)
  }
}
