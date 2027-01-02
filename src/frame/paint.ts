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
 *   border, paints its text, paints its children, then marks selection
 *   metadata, so later siblings overpaint earlier ones.
 * - Text lines are `layoutText(element, contentWidth)` reordered into
 *   visual order with the Unicode Bidirectional Algorithm (auto paragraph
 *   direction) and clipped to the content box; every painted cluster
 *   carries the merged `TextStyle`
 *   and hyperlink of the segment it came from, and an ellipsis inserted by a
 *   truncate mode takes the style of the adjacent kept cluster. A cluster
 *   whose segment background is default takes the effective box background
 *   inherited from its ancestors.
 * - An element with `overflow: hidden` or `overflow: scroll` clips its
 *   content: its `paintText` and its descendants paint only inside its
 *   padding box (border box minus borders). Clipping is applied per write:
 *   rows outside the clip are skipped, and a cluster that would straddle the
 *   clip's left or right edge is dropped whole (never a partial wide pair),
 *   so cells outside the clip keep whatever earlier siblings painted. A
 *   clipped border is truncated from the real border box: sides and corners
 *   outside the clip are skipped and horizontal lines are cut at the clip
 *   edge, never redrawn around the intersection. Hit rects of clipped
 *   descendants are intersected with the clip.
 * - `contentOffsetY` is a paint-only shift: a container paints in place, but
 *   its children paint shifted up by that many rows (finite, floored, default
 *   0, may be negative, otherwise unclamped) against the container's fixed
 *   padding-box clip, so scrolling needs no relayout and hit rects follow
 *   the shifted, clipped children.
 */

import {layoutText, plainText, textSegments, type BorderSide, type BorderStyle, type BorderText, type DOMElement, type ElementStyle} from '../dom/index.ts'
import {LayoutEdge, type Edges, type Rectangle, type Size} from '../layout/index.ts'
import {createScreen, markNoSelect, setText, type Screen, type SetTextOptions} from '../screen/index.ts'
import {expandTabs, mirrorCluster, reorderBidi, stringWidth, type TextWrapMode} from '../text/index.ts'
import {defaultStyle, stylesEqual, type Color, type TextStyle} from '../termio/index.ts'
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
const TAB_WIDTH = 8
const ELLIPSIS = '\u2026'
const NEWLINE = '\n'
const TAB = '\t'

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

/** One grapheme of the flattened segment stream; tabs are expanded and newlines kept. */
type StreamCluster = {
  readonly text: string
  readonly style: TextStyle
  readonly hyperlink: string | undefined
  readonly isNewline: boolean
}

/** One painted cluster with the style and hyperlink of its source cluster. */
type PaintedCluster = {
  readonly text: string
  readonly style: TextStyle
  readonly hyperlink: string | undefined
}

type MappedLine = {
  readonly clusters: readonly PaintedCluster[]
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
  paintElement(root, 0, 0, {screen, rects}, undefined, null)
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

/** The part of `rect` inside `clip`; `rect` itself when there is no clip. */
function clipRect(rect: Rectangle, clip: Rectangle | null): Rectangle {
  if (clip === null) return rect
  const x = Math.max(rect.x, clip.x)
  const y = Math.max(rect.y, clip.y)
  const right = Math.min(rect.x + rect.width, clip.x + clip.width)
  const bottom = Math.min(rect.y + rect.height, clip.y + clip.height)
  return {x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y)}
}

/**
 * Write single-line `text` at `(x, y)` clipped to `clip` (null = unclipped).
 * The text is cut at grapheme boundaries: a cluster wholly left of the clip
 * is skipped, a cluster wholly right of it ends the write, and a cluster
 * that would straddle either vertical edge is dropped whole so no partial
 * wide pair is written. Returns the column after the last kept cluster.
 */
function writeClipped(
  screen: Screen,
  x: number,
  y: number,
  text: string,
  style: TextStyle,
  options: SetTextOptions | undefined,
  clip: Rectangle | null,
): number {
  if (clip === null) return setText(screen, x, y, text, style, options)
  if (y < clip.y || y >= clip.y + clip.height) return x
  const left = clip.x
  const right = clip.x + clip.width
  let column = x
  let first: number | null = null
  let kept = ''
  for (const {segment} of SEGMENTER.segment(text)) {
    const width = stringWidth(segment)
    if (width === 0) {
      if (first !== null) kept += segment
      continue
    }
    if (column + width <= left) {
      column += width
      continue
    }
    if (column < left || column + width > right) {
      if (column < left) {
        column += width
        continue
      }
      break
    }
    if (first === null) first = column
    kept += segment
    column += width
  }
  if (first === null) return x
  setText(screen, first, y, kept, style, options)
  return column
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

function sideTextStyle(style: ElementStyle, side: BorderSide, effectiveBackground: Color | undefined): TextStyle {
  const base = defaultStyle()
  return {
    ...base,
    fg: style.borderColors?.[side] ?? style.borderColor ?? base.fg,
    bg: effectiveBackground ?? base.bg,
    dim: style.borderDim === true,
  }
}

function borderTextStyle(borderText: BorderText, style: ElementStyle, side: BorderSide, effectiveBackground: Color | undefined): TextStyle {
  const sideStyle = sideTextStyle(style, side, effectiveBackground)
  return {
    ...sideStyle,
    fg: borderText.color ?? sideStyle.fg,
    dim: borderText.dim ?? sideStyle.dim,
  }
}

/** True when every code point is a C0, DEL or C1 control; `setText` rejects those. */
function isControlCluster(text: string): boolean {
  let seen = false
  for (const character of text) {
    const code = character.codePointAt(0)
    if (code === undefined) return false
    if (!(code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f))) return false
    seen = true
  }
  return seen
}

/** `text` with every control code point removed. */
function stripControls(text: string): string {
  let stripped = ''
  for (const character of text) {
    const code = character.codePointAt(0)
    if (code === undefined) continue
    if (code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f)) continue
    stripped += character
  }
  return stripped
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
  effectiveBackground: Color | undefined,
  clip: Rectangle | null,
): void {
  const position = borderText.position ?? 'top'
  const insetLeft = sides.left ? 1 : 0
  const innerWidth = rect.width - insetLeft - (sides.right ? 1 : 0)
  if (innerWidth <= 0) return
  const row = position === 'top' ? rect.y : rect.y + rect.height - 1
  const lineStart = rect.x + insetLeft
  const cleaned = stripControls(borderText.text)
  const textWidth = stringWidth(cleaned)
  const align = borderText.align ?? 'center'
  // The renderer rejects non-finite offsets, but `dom.setStyle` accepts any
  // style object, so a non-finite value coerces to 0 here instead of
  // propagating NaN and silently dropping the border text.
  const rawOffset = borderText.offset ?? 0
  const offset = Number.isFinite(rawOffset) ? Math.floor(rawOffset) : 0
  const text = textWidth > innerWidth ? cutToColumns(cleaned, innerWidth) : cleaned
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
  writeClipped(
    screen,
    lineStart + start,
    row,
    text,
    borderTextStyle(borderText, style, position, effectiveBackground),
    undefined,
    clip,
  )
}

/** True when the cell column/row lies inside `clip` (null means unclipped). */
function inClip(clip: Rectangle | null, x: number, y: number): boolean {
  if (clip === null) return true
  return x >= clip.x && x < clip.x + clip.width && y >= clip.y && y < clip.y + clip.height
}

/**
 * Draw the border around the real (unclipped) border box `rect`. Clipping
 * truncates the real sides: a side or corner outside `clip` is skipped, a
 * horizontal line is cut at the clip edges, and no side is ever redrawn
 * around the intersected rectangle.
 */
function paintBorder(
  screen: Screen,
  element: DOMElement,
  rect: Rectangle,
  effectiveBackground: Color | undefined,
  clip: Rectangle | null,
): void {
  const style = element.style
  if (style.border === undefined) return
  if (rect.width <= 0 || rect.height <= 0) return
  const glyphs = BORDER_GLYPHS[style.border]
  const sides = activeSides(style, computedBorder(element))
  const topRow = sides.top ? rect.y : undefined
  const bottomRow = sides.bottom ? rect.y + rect.height - 1 : undefined
  const hasBottomLine = bottomRow !== undefined && bottomRow !== topRow
  if (topRow !== undefined) {
    writeClipped(screen, rect.x, topRow, horizontalLine(rect.width, glyphs, sides, 'top'), sideTextStyle(style, 'top', effectiveBackground), undefined, clip)
  }
  if (hasBottomLine && bottomRow !== undefined) {
    writeClipped(
      screen,
      rect.x,
      bottomRow,
      horizontalLine(rect.width, glyphs, sides, 'bottom'),
      sideTextStyle(style, 'bottom', effectiveBackground),
      undefined,
      clip,
    )
  }
  const rightX = rect.x + rect.width - 1
  const firstMiddle = sides.top ? rect.y + 1 : rect.y
  const lastMiddle = sides.bottom ? rect.y + rect.height - 1 : rect.y + rect.height
  for (let row = firstMiddle; row < lastMiddle; row++) {
    if (sides.left && inClip(clip, rect.x, row)) {
      setText(screen, rect.x, row, glyphs.left, sideTextStyle(style, 'left', effectiveBackground))
    }
    if (sides.right && (rightX !== rect.x || !sides.left) && inClip(clip, rightX, row)) {
      setText(screen, rightX, row, glyphs.right, sideTextStyle(style, 'right', effectiveBackground))
    }
  }
  const borderText = style.borderText
  if (borderText === undefined) return
  const position = borderText.position ?? 'top'
  const painted = position === 'top' ? topRow !== undefined : hasBottomLine
  if (painted) paintBorderText(screen, rect, style, sides, borderText, effectiveBackground, clip)
}

/**
 * Expand tabs exactly as `layoutText` does, recording for every code unit of
 * the expanded text the code unit it came from in the original plain text.
 * Every space produced by a tab maps to the tab itself, so a cluster formed
 * after expansion (such as a space plus a following combining mark) takes the
 * style of the segment owning that first expanded code unit.
 */
function expandedWithSource(plain: string): {readonly expanded: string; readonly source: readonly number[]} {
  const expanded = expandTabs(plain, TAB_WIDTH)
  const source: number[] = []
  let column = 0
  for (const {segment: text, index} of SEGMENTER.segment(plain)) {
    if (text === TAB) {
      const spaces = TAB_WIDTH - (column % TAB_WIDTH)
      for (let i = 0; i < spaces; i++) source.push(index)
      column += spaces
      continue
    }
    for (let i = 0; i < text.length; i++) source.push(index + i)
    // `\r\n` is one grapheme cluster, so any cluster containing `\n` resets the column.
    column = text.includes(NEWLINE) ? 0 : column + stringWidth(text)
  }
  if (source.length !== expanded.length) {
    throw new Error('paint: tab expansion length does not match the expanded text')
  }
  return {expanded, source}
}

/**
 * Flatten the segment stream into grapheme clusters, keeping newlines.
 * Segmentation runs over the tab-expanded text, exactly as in `layoutText`,
 * so the stream matches the layout lines cluster-for-cluster even when tab
 * expansion merges a following combining sequence into the last space; each
 * cluster carries the style and hyperlink of the segment owning its first
 * code unit in the original plain text.
 */
function streamClusters(element: DOMElement): StreamCluster[] {
  const segments = textSegments(element)
  const plain = plainText(element)
  const boundaries: {readonly start: number; readonly end: number; readonly style: TextStyle; readonly hyperlink: string | undefined}[] = []
  let offset = 0
  for (const segment of segments) {
    boundaries.push({start: offset, end: offset + segment.text.length, style: segment.style, hyperlink: segment.hyperlink})
    offset += segment.text.length
  }
  const {expanded, source} = expandedWithSource(plain)
  const clusters: StreamCluster[] = []
  let boundaryIndex = 0
  for (const {segment: text, index} of SEGMENTER.segment(expanded)) {
    const sourceIndex = source[index]
    if (sourceIndex === undefined) {
      throw new Error(`paint: grapheme cluster at index ${index} has no source segment`)
    }
    while (boundaryIndex < boundaries.length) {
      const boundary = boundaries[boundaryIndex]
      if (boundary === undefined || sourceIndex < boundary.end) break
      boundaryIndex++
    }
    const boundary = boundaries[boundaryIndex]
    if (boundary === undefined) {
      throw new Error(`paint: grapheme cluster at index ${index} has no source segment`)
    }
    const style = boundary.style
    const hyperlink = boundary.hyperlink
    // `\r\n` is one grapheme cluster, so any cluster containing `\n` is a newline.
    if (text.includes(NEWLINE)) {
      clusters.push({text: NEWLINE, style, hyperlink, isNewline: true})
      continue
    }
    // Remaining controls (lone `\r`, C0, DEL, C1) are zero width and `setText` rejects them.
    if (isControlCluster(text)) continue
    clusters.push({text, style, hyperlink, isNewline: false})
  }
  return clusters
}

function lineClusters(line: string): string[] {
  const out: string[] = []
  for (const {segment} of SEGMENTER.segment(line)) {
    if (!isControlCluster(segment)) out.push(segment)
  }
  return out
}

function streamWidth(clusters: readonly StreamCluster[]): number {
  let width = 0
  for (const cluster of clusters) {
    if (!cluster.isNewline) width += stringWidth(cluster.text)
  }
  return width
}

/**
 * Map wrapped or untruncated lines back onto the stream by walking both in
 * order. Newlines separate lines and spaces at a wrap break are dropped by
 * the wrapper; both are skipped while searching for the next painted cluster.
 */
function mapSequential(lines: readonly string[], clusters: readonly StreamCluster[]): MappedLine[] {
  let index = 0
  const mapped: MappedLine[] = []
  for (const line of lines) {
    const out: PaintedCluster[] = []
    for (const text of lineClusters(line)) {
      while (index < clusters.length) {
        const candidate = clusters[index]
        if (candidate === undefined) break
        if (candidate.text === text && !candidate.isNewline) break
        if (candidate.isNewline || (candidate.text === SPACE && text !== SPACE)) {
          index++
          continue
        }
        throw new Error(`paint: painted cluster ${JSON.stringify(text)} has no source in the segment stream`)
      }
      const source = clusters[index]
      if (source === undefined) {
        throw new Error(`paint: painted cluster ${JSON.stringify(text)} has no source in the segment stream`)
      }
      out.push({text: source.text, style: source.style, hyperlink: source.hyperlink})
      index++
    }
    mapped.push({clusters: out})
  }
  return mapped
}

function painted(cluster: StreamCluster): PaintedCluster {
  return {text: cluster.text, style: cluster.style, hyperlink: cluster.hyperlink}
}

/** Split a cluster sequence at newline markers into painted lines. */
function splitPainted(sequence: readonly StreamCluster[]): MappedLine[] {
  const lines: MappedLine[] = []
  let current: PaintedCluster[] = []
  for (const cluster of sequence) {
    if (cluster.isNewline) {
      lines.push({clusters: current})
      current = []
      continue
    }
    current.push(painted(cluster))
  }
  lines.push({clusters: current})
  return lines
}

/** Prefix clusters while their display width fits `budget`; newlines ride along. */
function takePrefix(clusters: readonly StreamCluster[], budget: number): StreamCluster[] {
  const kept: StreamCluster[] = []
  let used = 0
  for (const cluster of clusters) {
    const width = cluster.isNewline ? 0 : stringWidth(cluster.text)
    if (used + width > budget) break
    kept.push(cluster)
    used += width
  }
  return kept
}

/** Suffix clusters while their display width fits `budget`; newlines ride along. */
function takeSuffix(clusters: readonly StreamCluster[], budget: number): StreamCluster[] {
  const kept: StreamCluster[] = []
  let used = 0
  for (let i = clusters.length - 1; i >= 0; i--) {
    const cluster = clusters[i]
    if (cluster === undefined) continue
    const width = cluster.isNewline ? 0 : stringWidth(cluster.text)
    if (used + width > budget) break
    kept.unshift(cluster)
    used += width
  }
  return kept
}

/** The ellipsis borrows `adjacent`'s style; with nothing kept it takes the stream's first cluster. */
function ellipsisCluster(adjacent: StreamCluster | undefined, first: StreamCluster | undefined): StreamCluster {
  const source = adjacent ?? first
  if (source !== undefined) {
    return {text: ELLIPSIS, style: source.style, hyperlink: source.hyperlink, isNewline: false}
  }
  return {text: ELLIPSIS, style: defaultStyle(), hyperlink: undefined, isNewline: false}
}

/**
 * Map a truncated result back onto the stream. The kept budgets mirror
 * `wrapText` (width - 1 for one-sided truncation, half each for middle), so
 * the kept clusters and the adjacent cluster whose style the ellipsis takes
 * are exact.
 */
function mapTruncated(
  mode: Exclude<TextWrapMode, 'wrap'>,
  width: number,
  clusters: readonly StreamCluster[],
): MappedLine[] {
  const first = clusters.find((cluster) => !cluster.isNewline)
  // `wrapText` returns only the ellipsis at width 1; riding newlines would
  // push it onto a later line, so width 1 is exactly that one cluster.
  if (width <= 1) return splitPainted([ellipsisCluster(undefined, first)])
  switch (mode) {
    case 'truncate':
    case 'truncate-end': {
      const prefix = takePrefix(clusters, width - 1)
      const ellipsis = ellipsisCluster(prefix[prefix.length - 1], first)
      return splitPainted([...prefix, ellipsis])
    }
    case 'truncate-start': {
      const suffix = takeSuffix(clusters, width - 1)
      const ellipsis = ellipsisCluster(suffix[0], first)
      return splitPainted([ellipsis, ...suffix])
    }
    case 'truncate-middle': {
      const leftBudget = Math.floor(width / 2)
      const rightBudget = width - leftBudget - 1
      const prefix = takePrefix(clusters, leftBudget)
      const suffix = takeSuffix(clusters, rightBudget)
      const ellipsis = ellipsisCluster(prefix[prefix.length - 1] ?? suffix[0], first)
      return splitPainted([...prefix, ellipsis, ...suffix])
    }
  }
}

function mappedLines(element: DOMElement, contentWidth: number, clusters: readonly StreamCluster[]): MappedLine[] {
  if (clusters.length === 0) return []
  const lines = layoutText(element, contentWidth)
  const mode = element.style.textWrap ?? 'wrap'
  // Truncation happened exactly when the content is wider than the content box.
  if (contentWidth > 0 && mode !== 'wrap' && streamWidth(clusters) > contentWidth) {
    return mapTruncated(mode, contentWidth, clusters)
  }
  return mapSequential(lines, clusters)
}

/**
 * Consecutive clusters with the same style and hyperlink are written in one
 * `setText` call. A zero-width cluster never starts a run: `setText` attaches
 * zero-width text only to a cell it wrote, so a leading zero-width cluster of
 * a new run joins the previous run and lands on the previous cell. This arises
 * only when a dropped control broke grapheme segmentation, leaving the
 * combining sequence with no base of its own.
 */
function clusterRuns(clusters: readonly PaintedCluster[]): PaintedCluster[] {
  const runs: PaintedCluster[] = []
  for (const cluster of clusters) {
    const last = runs[runs.length - 1]
    if (
      last !== undefined &&
      ((stylesEqual(last.style, cluster.style) && last.hyperlink === cluster.hyperlink) ||
        stringWidth(cluster.text) === 0)
    ) {
      runs[runs.length - 1] = {text: last.text + cluster.text, style: last.style, hyperlink: last.hyperlink}
    } else {
      runs.push(cluster)
    }
  }
  return runs
}

/** A default segment background inherits the effective box background. */
function withEffectiveBackground(cluster: PaintedCluster, effectiveBackground: Color | undefined): PaintedCluster {
  if (effectiveBackground === undefined || cluster.style.bg.type !== 'default') return cluster
  return {...cluster, style: {...cluster.style, bg: effectiveBackground}}
}

function paintText(screen: Screen, element: DOMElement, rect: Rectangle, effectiveBackground: Color | undefined, clip: Rectangle | null): void {
  if (element.nodeName !== 'glyph-text') return
  const border = computedBorder(element)
  const padding = computedPadding(element)
  const contentX = rect.x + border.left + padding.left
  const contentY = rect.y + border.top + padding.top
  const contentWidth = rect.width - border.left - border.right - padding.left - padding.right
  const contentHeight = rect.height - border.top - border.bottom - padding.top - padding.bottom
  if (contentWidth <= 0 || contentHeight <= 0) return
  const contentRight = contentX + contentWidth
  const contentBottom = contentY + contentHeight
  const noSelect = element.style.noSelect === true
  const lines = mappedLines(element, contentWidth, streamClusters(element))
  for (let row = 0; row < lines.length; row++) {
    const line = lines[row]
    if (line === undefined) continue
    const y = contentY + row
    if (y >= contentBottom) break
    // Reorder the line's clusters into visual order (UAX #9, auto paragraph
    // direction) before clipping: explicit formatting clusters removed by
    // X9 drop out, and odd-level clusters take their mirroring glyph.
    const reordered = reorderBidi(line.clusters.map((cluster) => cluster.text), 'auto')
    const visualClusters: PaintedCluster[] = []
    for (const index of reordered.visual) {
      const cluster = line.clusters[index]
      if (cluster === undefined) continue
      visualClusters.push(reordered.mirrored.has(index) ? {...cluster, text: mirrorCluster(cluster.text)} : cluster)
    }
    // Clip at the cluster level before merging runs, so a run cut mid-way
    // never writes past the right edge and no partial wide pair is written.
    const kept: PaintedCluster[] = []
    let clipX = contentX
    for (const cluster of visualClusters) {
      const width = stringWidth(cluster.text)
      if (width === 0) {
        if (clipX >= contentX && clipX <= contentRight) kept.push(withEffectiveBackground(cluster, effectiveBackground))
        continue
      }
      if (clipX + width > contentRight) break
      kept.push(withEffectiveBackground(cluster, effectiveBackground))
      clipX += width
    }
    let x = contentX
    for (const run of clusterRuns(kept)) {
      if (x >= screen.width) break
      const options: SetTextOptions = {
        ...(run.hyperlink === undefined ? {} : {hyperlink: run.hyperlink}),
        ...(noSelect ? {noSelect: true} : {}),
      }
      writeClipped(screen, x, y, run.text, run.style, options, clip)
      x += stringWidth(run.text)
    }
  }
}

/** The padding box: the border box minus borders, where clipped children paint. */
function paddingBox(element: DOMElement, rect: Rectangle): Rectangle {
  const border = computedBorder(element)
  return {
    x: rect.x + border.left,
    y: rect.y + border.top,
    width: rect.width - border.left - border.right,
    height: rect.height - border.top - border.bottom,
  }
}

/** The paint-only child shift in rows; a non-finite direct DOM value coerces to 0, as for border text offsets. */
function contentOffsetYOf(element: DOMElement): number {
  const raw = element.style.contentOffsetY ?? 0
  return Number.isFinite(raw) ? Math.floor(raw) : 0
}

function paintElement(
  element: DOMElement,
  parentX: number,
  parentY: number,
  ctx: PaintContext,
  inheritedBackground: Color | undefined,
  inheritedClip: Rectangle | null,
): void {
  const layout = element.layout
  if (layout === null) return
  if (layout.getDisplay() === 'none') return
  const rect: Rectangle = {
    x: parentX + layout.getComputedLeft(),
    y: parentY + layout.getComputedTop(),
    width: layout.getComputedWidth(),
    height: layout.getComputedHeight(),
  }
  const clip = clipRect(rect, inheritedClip)
  if (inheritedClip !== null && (clip.width <= 0 || clip.height <= 0)) {
    // An ancestor's overflow clip leaves nothing of this subtree visible:
    // it paints nothing and is not hittable. An unclipped zero-size box can
    // still have visible children (overflow: visible), so only the inherited
    // clip justifies skipping.
    return
  }
  ctx.rects.set(element, clip)
  const style = element.style
  const effectiveBackground = style.backgroundColor ?? inheritedBackground
  if (style.backgroundColor !== undefined) {
    fillRows(ctx.screen, clipRect(rect, inheritedClip), backgroundStyle(style.backgroundColor))
  }
  paintBorder(ctx.screen, element, rect, effectiveBackground, inheritedClip)
  paintText(ctx.screen, element, rect, effectiveBackground, inheritedClip)
  const overflow = style.layout?.overflow ?? layout.getOverflow()
  const childClip = overflow === 'visible' ? inheritedClip : clipRect(paddingBox(element, rect), inheritedClip)
  // Children paint from a shifted origin against the fixed clip above: the
  // container itself stays put, and the existing clip intersection decides
  // which shifted children paint and which hit rects they keep.
  const childOriginY = rect.y - contentOffsetYOf(element)
  for (const child of element.children) {
    if (child.nodeName === '#text') continue
    paintElement(child, rect.x, childOriginY, ctx, effectiveBackground, childClip)
  }
  const noSelect = style.noSelect
  if (noSelect === true || noSelect === 'from-left-edge') {
    markNoSelect(ctx.screen, clipRect(rect, inheritedClip), noSelect)
  }
}
