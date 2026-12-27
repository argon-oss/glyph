/**
 * The flexbox engine: a pure procedure over the tree of `LayoutInternals`
 * plus the available size. It reads styles, calls measure functions on leaves
 * and writes boxes into each node's `computed` record.
 *
 * No engine state survives a call, so the same tree can be laid out again for
 * a different size without leftovers.
 *
 * Invariants:
 * - `display: none` nodes are excluded from flex flow and get a zero box;
 *   their subtrees are not laid out.
 * - A computed width/height is a border-box size (content + padding +
 *   border), never including margins. A computed left/top is relative to the
 *   parent's border box and includes the node's margins and relative insets.
 * - Only the outer `performLayout` pass writes `computed` boxes. Measurement
 *   passes return sizes and never write a box, so an intermediate measure
 *   cannot be observed through the getters.
 * - Percentage lengths resolve against the parent's content box on the same
 *   axis; on an axis whose size is not definite they behave as `auto`.
 * - Flexible lengths follow css-flexbox-1 §9.7: items flex from their flex
 *   base size and min/max violations are frozen in rounds until none remain.
 * - Lines of a wrapping container stack from the content-box cross start;
 *   `align-content` is not part of the style surface and is never consulted.
 * - `overflow` never changes geometry: it is a rendering concern.
 * - An absolutely positioned child is laid out against its parent's padding
 *   box. On an axis without insets its static position follows the parent's
 *   `justify-content` (main axis) or cross alignment (cross axis), as if it
 *   were the sole flex item.
 */
import type {
  LayoutBox,
  LayoutInternals,
  LayoutMeasureMode,
  LayoutMeasureResult,
  FlexBasis,
  Length,
  NodeStyle,
  PhysicalAxis,
} from './types.ts'
import {
  applyAspectRatio,
  atMostSize,
  boxModel,
  clampToBounds,
  definiteSize,
  exactSize,
  extent,
  fixedBorder,
  innerAvailable,
  resolveLength,
  type BoxModel,
  type OwnerRef,
  type SizeConstraint,
  UNCONSTRAINED,
} from './resolve.ts'

// -- Axes ----------------------------------------------------------------------

type Flow = 'normal' | 'reverse'

type Axes = {
  readonly main: PhysicalAxis
  readonly cross: PhysicalAxis
  readonly mainFlow: Flow
  readonly wrap: boolean
  readonly wrapReverse: boolean
}

function axesOf(style: NodeStyle): Axes {
  const wrapReverse = style.flexWrap === 'wrap-reverse'
  const wrap = style.flexWrap === 'wrap' || wrapReverse
  switch (style.flexDirection) {
    case 'row':
      return {main: 'row', cross: 'column', mainFlow: 'normal', wrap, wrapReverse}
    case 'row-reverse':
      return {main: 'row', cross: 'column', mainFlow: 'reverse', wrap, wrapReverse}
    case 'column':
      return {main: 'column', cross: 'row', mainFlow: 'normal', wrap, wrapReverse}
    case 'column-reverse':
      return {main: 'column', cross: 'row', mainFlow: 'reverse', wrap, wrapReverse}
  }
}

function gapFor(style: NodeStyle, axis: PhysicalAxis): number {
  return axis === 'row' ? style.columnGap : style.rowGap
}

type Align = 'flex-start' | 'flex-end' | 'center' | 'stretch'

function alignOf(parentStyle: NodeStyle, childStyle: NodeStyle): Align {
  const declared = childStyle.alignSelf === 'auto' ? parentStyle.alignItems : childStyle.alignSelf
  switch (declared) {
    case 'flex-start':
      return 'flex-start'
    case 'flex-end':
      return 'flex-end'
    case 'center':
      return 'center'
    case 'stretch':
    case 'auto':
      return 'stretch'
  }
}

/** Float tolerance when comparing content sums against a bound. */
const EPSILON = 1e-6

/** The result of laying out a node: its border-box size. */
export type NodeSize = {
  readonly width: number
  readonly height: number
}

/** Container-level facts shared by every step of one container's layout. */
type Context = {
  readonly style: NodeStyle
  readonly axes: Axes
  readonly mainBox: BoxModel
  readonly crossBox: BoxModel
  /** Inner main size when the main constraint or style makes it definite. */
  readonly fixedMain: number | null
  /** Inner cross size when the cross constraint or style makes it definite. */
  readonly fixedCross: number | null
  /** Main-axis budget: the fixed size, the at-most bound, or null if free. */
  readonly availMain: number | null
  readonly availCross: number | null
  readonly mainMode: SizeConstraint['mode']
  readonly crossMode: SizeConstraint['mode']
  readonly gapMain: number
  readonly gapCross: number
  /** Percentage reference for the children: the definite content box. */
  readonly childRef: OwnerRef
}

/** A flex item, from flex base determination through final placement. */
type Item = {
  readonly node: LayoutInternals
  readonly style: NodeStyle
  readonly mainBox: BoxModel
  readonly crossBox: BoxModel
  readonly align: Align
  /** Unclamped flex base size along the main axis (border box). */
  readonly base: number
  /** Clamped hypothetical main size (border box). */
  readonly hypothetical: number
  /** Resolved main size (border box). */
  main: number
  /** Resolved cross size (border box). */
  cross: number
  frozen: boolean
  /** Min/max violation of the last flex round; positive means clamped up. */
  violation: number
  /** Border-box start along the main axis, relative to the container. */
  mainPos: number
  /** Border-box start along the cross axis, relative to the container. */
  crossPos: number
}

type Line = {
  readonly items: Item[]
  /** Inner main size this line is laid out and justified within. */
  inner: number
  /** Cross size of the line. */
  crossSize: number
}

// -- Entry point -----------------------------------------------------------------

/**
 * Lays out `node` under margin-box constraints and returns its border-box
 * size. When `performLayout` is false no `computed` box is written anywhere in
 * the subtree; when true every box (sizes and positions) is written.
 */
export function layoutNode(
  node: LayoutInternals,
  width: SizeConstraint,
  height: SizeConstraint,
  ref: OwnerRef,
  performLayout: boolean,
): NodeSize {
  if (node.style.display === 'none') {
    if (performLayout) zeroSubtree(node)
    return {width: 0, height: 0}
  }
  if (node.measure !== null) return layoutLeaf(node, width, height, ref, performLayout)
  if (node.children.length === 0) return layoutEmpty(node, width, height, ref, performLayout)
  return layoutContainer(node, width, height, ref, performLayout)
}

/** Zero the computed boxes of a subtree that is excluded from layout. */
function zeroSubtree(node: LayoutInternals): void {
  writeBox(node.computed, {left: 0, top: 0, width: 0, height: 0})
  for (const child of node.children) zeroSubtree(child)
}

function writeBox(target: LayoutBox, box: LayoutBox): void {
  target.left = box.left
  target.top = box.top
  target.width = box.width
  target.height = box.height
}

// -- Shared sizing helpers ---------------------------------------------------------

// -- Leaves --------------------------------------------------------------------

type LeafInput = {
  readonly mode: LayoutMeasureMode
  readonly available: number | undefined
}

function leafInput(constraint: SizeConstraint, box: BoxModel, fixed: number | null): LeafInput {
  if (fixed !== null) return {mode: 'exactly', available: fixed}
  if (constraint.mode === 'undefined') return {mode: 'undefined', available: undefined}
  return {mode: 'at-most', available: innerAvailable(constraint, box) ?? 0}
}

function layoutLeaf(
  node: LayoutInternals,
  widthConstraint: SizeConstraint,
  heightConstraint: SizeConstraint,
  ref: OwnerRef,
  performLayout: boolean,
): NodeSize {
  const widthBox = boxModel(node.style, 'row', ref)
  const heightBox = boxModel(node.style, 'column', ref)
  const sized = applyAspectRatio(
    node.style,
    widthBox,
    heightBox,
    fixedBorder(widthConstraint, widthBox),
    fixedBorder(heightConstraint, heightBox),
  )
  const fixedWidth = sized.width === null ? null : sized.width - widthBox.pb
  const fixedHeight = sized.height === null ? null : sized.height - heightBox.pb
  const widthInput = leafInput(widthConstraint, widthBox, fixedWidth)
  const heightInput = leafInput(heightConstraint, heightBox, fixedHeight)

  let measured: LayoutMeasureResult
  if (node.measure === null) {
    measured = {width: 0, height: 0}
  } else if (fixedWidth !== null && fixedHeight !== null) {
    // Both axes are already decided; measuring could not change a size.
    measured = {width: fixedWidth, height: fixedHeight}
  } else {
    measured = node.measure(
      widthInput.available,
      widthInput.mode,
      heightInput.available,
      heightInput.mode,
    )
  }

  const width = leafAxisSize(fixedWidth, measured.width, widthInput, widthBox)
  const height = leafAxisSize(fixedHeight, measured.height, heightInput, heightBox)
  if (performLayout) writeBox(node.computed, {left: node.computed.left, top: node.computed.top, width, height})
  return {width, height}
}

function leafAxisSize(fixed: number | null, measured: number, input: LeafInput, box: BoxModel): number {
  if (fixed !== null) return fixed + box.pb
  const content = Math.max(0, measured)
  const capped = input.mode === 'at-most' && input.available !== undefined
    ? Math.min(content, input.available)
    : content
  return clampToBounds(capped + box.pb, box)
}

// -- Containers without children -----------------------------------------------------

function layoutEmpty(
  node: LayoutInternals,
  widthConstraint: SizeConstraint,
  heightConstraint: SizeConstraint,
  ref: OwnerRef,
  performLayout: boolean,
): NodeSize {
  const rowBox = boxModel(node.style, 'row', ref)
  const colBox = boxModel(node.style, 'column', ref)
  const sized = applyAspectRatio(
    node.style,
    rowBox,
    colBox,
    fixedBorder(widthConstraint, rowBox),
    fixedBorder(heightConstraint, colBox),
  )
  // Content size is zero; only min/max bounds and padding/border remain.
  const width = sized.width ?? clampToBounds(rowBox.pb, rowBox)
  const height = sized.height ?? clampToBounds(colBox.pb, colBox)
  if (performLayout) writeBox(node.computed, {left: node.computed.left, top: node.computed.top, width, height})
  return {width, height}
}

// -- Containers ----------------------------------------------------------------------

function layoutContainer(
  node: LayoutInternals,
  widthConstraint: SizeConstraint,
  heightConstraint: SizeConstraint,
  ref: OwnerRef,
  performLayout: boolean,
): NodeSize {
  const style = node.style
  const axes = axesOf(style)
  const rowBox = boxModel(style, 'row', ref)
  const colBox = boxModel(style, 'column', ref)
  const mainRow = axes.main === 'row'
  const mainBox = mainRow ? rowBox : colBox
  const crossBox = mainRow ? colBox : rowBox
  const mainConstraint = mainRow ? widthConstraint : heightConstraint
  const crossConstraint = mainRow ? heightConstraint : widthConstraint
  const sized = applyAspectRatio(
    style,
    rowBox,
    colBox,
    mainRow ? fixedBorder(mainConstraint, mainBox) : fixedBorder(crossConstraint, crossBox),
    mainRow ? fixedBorder(crossConstraint, crossBox) : fixedBorder(mainConstraint, mainBox),
  )
  // Both axes are definite in the container's own flow; the ratio only fills
  // in an axis that neither the constraint nor the style made definite.
  const mainBorderSize = mainRow ? sized.width : sized.height
  const crossBorderSize = mainRow ? sized.height : sized.width
  const fixedMain = mainBorderSize === null ? null : mainBorderSize - mainBox.pb
  const fixedCross = crossBorderSize === null ? null : crossBorderSize - crossBox.pb

  const ctx: Context = {
    style,
    axes,
    mainBox,
    crossBox,
    fixedMain,
    fixedCross,
    availMain: fixedMain ?? innerAvailable(mainConstraint, mainBox),
    availCross: fixedCross ?? innerAvailable(crossConstraint, crossBox),
    mainMode: mainConstraint.mode,
    crossMode: crossConstraint.mode,
    gapMain: gapFor(style, axes.main),
    gapCross: gapFor(style, axes.cross),
    childRef: {
      width: mainRow ? fixedMain : fixedCross,
      height: mainRow ? fixedCross : fixedMain,
    },
  }

  const flow: LayoutInternals[] = []
  const absolute: LayoutInternals[] = []
  for (const child of node.children) {
    if (child.style.display === 'none') {
      if (performLayout) zeroSubtree(child)
    } else if (child.style.positionType === 'absolute') {
      absolute.push(child)
    } else {
      flow.push(child)
    }
  }

  const items = flow.map((child) => createItem(ctx, child))
  const lines = collectLines(ctx, items)
  const innerMain = resolveMain(ctx, lines)
  const innerCross = resolveCross(ctx, lines, performLayout)
  const width = (mainRow ? innerMain : innerCross) + rowBox.pb
  const height = (mainRow ? innerCross : innerMain) + colBox.pb

  if (performLayout) {
    placeItems(ctx, lines, innerMain, innerCross)
    node.computed.width = width
    node.computed.height = height
    for (const child of absolute) {
      layoutAbsolute(ctx, child, width, height, innerMain, innerCross)
    }
  }
  return {width, height}
}

// -- Step 1: flex base sizes --------------------------------------------------------------

function createItem(ctx: Context, child: LayoutInternals): Item {
  const mainBox = boxModel(child.style, ctx.axes.main, ctx.childRef)
  const crossBox = boxModel(child.style, ctx.axes.cross, ctx.childRef)
  const align = alignOf(ctx.style, child.style)
  const base = flexBaseOf(ctx, child, mainBox, align)
  const hypothetical = clampToBounds(base, mainBox)
  return {
    node: child,
    style: child.style,
    mainBox,
    crossBox,
    align,
    base,
    hypothetical,
    main: hypothetical,
    cross: 0,
    frozen: false,
    violation: 0,
    mainPos: 0,
    crossPos: 0,
  }
}

type MutableStyleFields = {width?: Length; height?: Length; flexBasis?: FlexBasis}

/**
 * A read-only view of a node with a few style fields replaced. Used only for
 * measurement passes, which never write boxes, so sharing the records is safe.
 */
function styleView(node: LayoutInternals, patch: MutableStyleFields): LayoutInternals {
  return {
    style: {...node.style, ...patch},
    children: node.children,
    measure: node.measure,
    computed: node.computed,
    rounded: node.rounded,
  }
}

function flexBaseOf(ctx: Context, child: LayoutInternals, mainBox: BoxModel, align: Align): number {
  const basis = child.style.flexBasis
  if (basis.kind === 'points') return Math.max(basis.value, mainBox.pb)
  if (basis.kind === 'percent') {
    const resolved = resolveLength(basis, ctx.fixedMain)
    // A percentage basis against an indefinite main size behaves as content.
    if (resolved !== null) return Math.max(resolved, mainBox.pb)
  } else if (basis.kind === 'auto') {
    const styled = definiteSize(mainBox)
    if (styled !== null) return styled
  }
  // Content sizing: measure the subtree under the constraints it would
  // inherit if its main size were auto. `flex-basis: content` ignores the
  // item's own main size property, so measure a view without it. Content-based
  // bases are max-content, as in css-flexbox-1 §9.2: a growing container
  // whose content is wider than its share needs `flex-basis: 0` to take only
  // the remaining space.
  const content =
    basis.kind === 'content'
      ? styleView(child, {
          flexBasis: {kind: 'auto'},
          ...(ctx.axes.main === 'row' ? {width: {kind: 'auto'}} : {height: {kind: 'auto'}}),
        })
      : child
  const width = autoAxisConstraint(ctx, 'row', content, align)
  const height = autoAxisConstraint(ctx, 'column', content, align)
  const measured = layoutNode(content, width, height, ctx.childRef, false)
  return Math.max(extent(measured, ctx.axes.main), mainBox.pb)
}

function autoAxisConstraint(
  ctx: Context,
  axis: PhysicalAxis,
  child: LayoutInternals,
  align: Align,
): SizeConstraint {
  const box = boxModel(child.style, axis, ctx.childRef)
  const styled = definiteSize(box)
  if (styled !== null) return exactSize(styled + box.margin)
  const isCross = axis === ctx.axes.cross
  if (isCross && align === 'stretch' && !ctx.axes.wrap && ctx.fixedCross !== null) {
    // A stretched child of a single-line container with a definite cross size
    // fills that content size including its own margins.
    return exactSize(ctx.fixedCross)
  }
  const avail = axis === ctx.axes.main ? ctx.availMain : ctx.availCross
  return avail === null ? UNCONSTRAINED : atMostSize(avail)
}

// -- Step 2: collect items into lines -------------------------------------------------------

function collectLines(ctx: Context, items: Item[]): Line[] {
  const lines: Line[] = []
  let current: Item[] = []
  let used = 0
  for (const item of items) {
    const outer = item.hypothetical + item.mainBox.margin
    const gap = current.length > 0 ? ctx.gapMain : 0
    const bound = ctx.availMain
    if (ctx.axes.wrap && current.length > 0 && bound !== null && used + gap + outer > bound + EPSILON) {
      lines.push({items: current, inner: 0, crossSize: 0})
      current = [item]
      used = outer
      continue
    }
    used += gap + outer
    current.push(item)
  }
  if (current.length > 0) lines.push({items: current, inner: 0, crossSize: 0})
  return lines
}

// -- Step 3: main axis ------------------------------------------------------------------------

function sumHypothetical(items: readonly Item[], gap: number): number {
  let total = gap * Math.max(0, items.length - 1)
  for (const item of items) total += item.hypothetical + item.mainBox.margin
  return total
}

function sumResolved(items: readonly Item[], gap: number): number {
  let total = gap * Math.max(0, items.length - 1)
  for (const item of items) total += item.main + item.mainBox.margin
  return total
}

/** The inner main size a line flexes against, before and after flexing. */
function lineFlexBase(ctx: Context, hypothetical: number): number {
  const pb = ctx.mainBox.pb
  if (ctx.fixedMain !== null) return ctx.fixedMain
  if (ctx.mainMode === 'at-most' && ctx.availMain !== null) {
    const fit = Math.min(hypothetical, ctx.availMain)
    return clampToBounds(fit + pb, ctx.mainBox) - pb
  }
  return clampToBounds(hypothetical + pb, ctx.mainBox) - pb
}

/**
 * Resolves flexible lengths and main-axis justification for every line.
 * Returns the container's inner main size.
 */
function resolveMain(ctx: Context, lines: Line[]): number {
  let widest = 0
  for (const line of lines) {
    const gaps = ctx.gapMain * Math.max(0, line.items.length - 1)
    const flexBase = lineFlexBase(ctx, sumHypothetical(line.items, ctx.gapMain))
    resolveFlexibleLengths(line.items, flexBase, gaps)
    line.inner = flexBase
    justifyLine(ctx, line)
    const span = sumResolved(line.items, ctx.gapMain)
    if (span > widest) widest = span
  }
  if (ctx.fixedMain !== null) return ctx.fixedMain
  // A content-sized main axis is the widest line's result, clamped by min/max.
  // An at-most bound is available space, not a maximum: content that does not
  // fit overflows rather than being squashed.
  return clampToBounds(widest + ctx.mainBox.pb, ctx.mainBox) - ctx.mainBox.pb
}

/**
 * css-flexbox-1 §9.7. `available` is the inner main size the line flexes
 * within and `gaps` the total main-axis gap size of the line. Leaves each
 * item's `main` at its final border-box size.
 */
function resolveFlexibleLengths(items: Item[], available: number, gaps: number): void {
  const initialFree = available - sumHypothetical(items, gaps)
  const growing = initialFree > 0
  for (const item of items) {
    item.frozen = false
    item.violation = 0
    item.main = item.base
    const factor = growing ? item.style.flexGrow : item.style.flexShrink
    const outside = growing ? item.base > item.hypothetical : item.base < item.hypothetical
    if (factor === 0 || outside) {
      item.frozen = true
      item.main = item.hypothetical
    }
  }

  for (let pass = 0; pass <= items.length; pass++) {
    const unfrozen = items.filter((item) => !item.frozen)
    if (unfrozen.length === 0) break

    // Remaining free space: frozen items at their frozen size, the rest at
    // their flex base size.
    let remaining = available - gaps
    for (const item of items) {
      remaining -= (item.frozen ? item.main : item.base) + item.mainBox.margin
    }
    const factorOf = (item: Item): number => (growing ? item.style.flexGrow : item.style.flexShrink)
    const factorSum = unfrozen.reduce((sum, item) => sum + factorOf(item), 0)
    if (factorSum < 1) {
      // css-flexbox-1 §9.7 step 4b: factors below one take that fraction of
      // the initial free space.
      const limited = initialFree * factorSum
      if (Math.abs(limited) < Math.abs(remaining)) remaining = limited
    }

    if (growing) {
      for (const item of unfrozen) {
        item.main = item.base + (factorSum > 0 ? remaining * (factorOf(item) / factorSum) : 0)
      }
    } else {
      const scaled = unfrozen.map((item) => item.style.flexShrink * item.base)
      const scaledSum = scaled.reduce((sum, value) => sum + value, 0)
      unfrozen.forEach((item, index) => {
        const share = scaledSum > 0 ? (scaled[index] ?? 0) / scaledSum : 0
        item.main = item.base + remaining * share
      })
    }

    let totalViolation = 0
    for (const item of unfrozen) {
      const clamped = clampToBounds(item.main, item.mainBox)
      item.violation = clamped - item.main
      totalViolation += item.violation
      item.main = clamped
    }
    if (Math.abs(totalViolation) <= EPSILON) {
      for (const item of unfrozen) item.frozen = true
    } else {
      // Freeze only the kind of violation that dominates the line.
      for (const item of unfrozen) {
        if (item.violation * totalViolation > 0) item.frozen = true
      }
    }
  }
}

function fallbackJustify(justify: NodeStyle['justifyContent']): NodeStyle['justifyContent'] {
  switch (justify) {
    case 'space-between':
    case 'space-around':
    case 'space-evenly':
      // Overflowing lines fall back to safe start alignment.
      return 'flex-start'
    default:
      return justify
  }
}

/** Justifies one line's items along the main axis and stores `mainPos`. */
function justifyLine(ctx: Context, line: Line): void {
  const items = line.items
  const count = items.length
  const free = line.inner - sumResolved(items, ctx.gapMain)
  const justify = free >= 0 ? ctx.style.justifyContent : fallbackJustify(ctx.style.justifyContent)
  let leading = 0
  let between = ctx.gapMain
  switch (justify) {
    case 'flex-start':
      break
    case 'flex-end':
      leading = free
      break
    case 'center':
      leading = free / 2
      break
    case 'space-between':
      if (count > 1) between += free / (count - 1)
      break
    case 'space-around':
      if (count > 0) {
        leading = free / (2 * count)
        between += free / count
      }
      break
    case 'space-evenly':
      leading = free / (count + 1)
      between += free / (count + 1)
      break
  }
  const reverse = ctx.axes.mainFlow === 'reverse'
  let cursor = leading
  for (const item of items) {
    const outer = item.main + item.mainBox.margin
    item.mainPos = reverse
      ? ctx.mainBox.pbStart + line.inner - cursor - outer + item.mainBox.marginStart
      : ctx.mainBox.pbStart + cursor + item.mainBox.marginStart
    cursor += outer + between
  }
}

// -- Step 4: cross axis ----------------------------------------------------------------------------

/**
 * Resolves cross sizes of items and lines, stretches items where required
 * (only when laying out) and writes `crossPos`. Returns the inner cross size.
 */
function resolveCross(ctx: Context, lines: Line[], performLayout: boolean): number {
  // A nowrap container is single-line: its line fills the container's inner
  // cross size, so stretched items are exact during the first pass.
  const singleFixed = !ctx.axes.wrap && ctx.fixedCross !== null
  for (const line of lines) {
    for (const item of line.items) {
      const styled = definiteSize(item.crossBox)
      const stretchNow = item.align === 'stretch' && styled === null && singleFixed
      const crossConstraint: SizeConstraint =
        styled !== null
          ? exactSize(styled + item.crossBox.margin)
          : stretchNow && ctx.fixedCross !== null
            ? exactSize(ctx.fixedCross)
            : ctx.availCross === null
              ? UNCONSTRAINED
              : atMostSize(ctx.availCross)
      const laysOutNow = performLayout && !(item.align === 'stretch' && styled === null && !stretchNow)
      const constraints = axisConstraints(ctx, exactSize(item.main + item.mainBox.margin), crossConstraint)
      const result = layoutNode(item.node, constraints.width, constraints.height, ctx.childRef, laysOutNow)
      item.cross = extent(result, ctx.axes.cross)
    }
    line.crossSize = singleFixed && ctx.fixedCross !== null
      ? ctx.fixedCross
      : maxOuterCross(line.items)
  }

  const innerCross = resolveInnerCross(ctx, lines, singleFixed)
  if (!performLayout || lines.length === 0) return innerCross

  let offset = ctx.crossBox.pbStart
  for (const line of lines) {
    for (const item of line.items) {
      const needsStretch = item.align === 'stretch' && definiteSize(item.crossBox) === null &&
        !(singleFixed && ctx.fixedCross !== null)
      if (needsStretch) {
        const constraints = axisConstraints(
          ctx,
          exactSize(item.main + item.mainBox.margin),
          exactSize(line.crossSize),
        )
        const result = layoutNode(item.node, constraints.width, constraints.height, ctx.childRef, true)
        item.cross = extent(result, ctx.axes.cross)
      }
      const forward = offset + crossOffsetInLine(item, line.crossSize)
      item.crossPos = ctx.axes.wrapReverse
        ? 2 * ctx.crossBox.pbStart + innerCross - forward - item.cross +
          item.crossBox.marginStart - item.crossBox.marginEnd
        : forward
    }
    offset += line.crossSize + ctx.gapCross
  }
  return innerCross
}

/** Map main/cross constraints onto width/height constraints for a child. */
function axisConstraints(
  ctx: Context,
  main: SizeConstraint,
  cross: SizeConstraint,
): {width: SizeConstraint; height: SizeConstraint} {
  return ctx.axes.main === 'row'
    ? {width: main, height: cross}
    : {width: cross, height: main}
}

function maxOuterCross(items: readonly Item[]): number {
  let largest = 0
  for (const item of items) {
    const outer = item.cross + item.crossBox.margin
    if (outer > largest) largest = outer
  }
  return largest
}

function resolveInnerCross(ctx: Context, lines: Line[], singleFixed: boolean): number {
  if (ctx.fixedCross !== null) return ctx.fixedCross
  let total = ctx.gapCross * Math.max(0, lines.length - 1)
  for (const line of lines) total += line.crossSize
  // An at-most bound is available space: content that does not fit overflows.
  const inner = clampToBounds(total + ctx.crossBox.pb, ctx.crossBox) - ctx.crossBox.pb
  if (!singleFixed && !ctx.axes.wrap && lines.length === 1) {
    const only = lines[0]
    if (only !== undefined) only.crossSize = inner
  }
  return inner
}

function crossOffsetInLine(item: Item, lineCross: number): number {
  const outer = item.cross + item.crossBox.margin
  switch (item.align) {
    case 'flex-start':
      return item.crossBox.marginStart
    case 'flex-end':
      return lineCross - item.crossBox.marginEnd - item.cross
    case 'center':
      return (lineCross - outer) / 2 + item.crossBox.marginStart
    case 'stretch':
      return item.crossBox.marginStart
  }
}

// -- Placement ------------------------------------------------------------------------------------

function relativeOffset(style: NodeStyle, axis: PhysicalAxis, parentContent: number): number {
  const start: Length = axis === 'row' ? style.left : style.top
  const end: Length = axis === 'row' ? style.right : style.bottom
  const startValue = resolveLength(start, parentContent)
  if (startValue !== null) return startValue
  const endValue = resolveLength(end, parentContent)
  if (endValue !== null) return -endValue
  return 0
}

/** Adds relative offsets and writes each item's final left/top. */
function placeItems(ctx: Context, lines: Line[], innerMain: number, innerCross: number): void {
  const mainRow = ctx.axes.main === 'row'
  for (const line of lines) {
    for (const item of line.items) {
      const mainPos = item.mainPos + relativeOffset(item.style, ctx.axes.main, innerMain)
      const crossPos = item.crossPos + relativeOffset(item.style, ctx.axes.cross, innerCross)
      const box: LayoutBox = item.node.computed
      if (mainRow) {
        box.left = mainPos
        box.top = crossPos
      } else {
        box.top = mainPos
        box.left = crossPos
      }
    }
  }
}

// -- Absolutely positioned children -----------------------------------------------------------------

function layoutAbsolute(
  ctx: Context,
  child: LayoutInternals,
  width: number,
  height: number,
  innerMain: number,
  innerCross: number,
): void {
  const style = child.style
  const cbWidth = width - ctx.style.border.left - ctx.style.border.right
  const cbHeight = height - ctx.style.border.top - ctx.style.border.bottom
  const ref: OwnerRef = {width: cbWidth, height: cbHeight}
  const rowBox = boxModel(style, 'row', ref)
  const colBox = boxModel(style, 'column', ref)
  const left = resolveLength(style.left, cbWidth)
  const right = resolveLength(style.right, cbWidth)
  const top = resolveLength(style.top, cbHeight)
  const bottom = resolveLength(style.bottom, cbHeight)

  const result = layoutNode(
    child,
    absoluteAxisConstraint(rowBox, left, right, cbWidth),
    absoluteAxisConstraint(colBox, top, bottom, cbHeight),
    ref,
    true,
  )

  // The containing block is the parent's padding box: insets measure from the
  // inside of the border, and percentages resolve against the padding box.
  const mainRow = ctx.axes.main === 'row'
  const innerWidth = mainRow ? innerMain : innerCross
  const innerHeight = mainRow ? innerCross : innerMain
  const staticX = staticPosition(
    ctx,
    mainRow ? 'main' : 'cross',
    result.width + rowBox.margin,
    innerWidth,
    rowBox.marginStart,
    rowBox.marginEnd,
  )
  const staticY = staticPosition(
    ctx,
    mainRow ? 'cross' : 'main',
    result.height + colBox.margin,
    innerHeight,
    colBox.marginStart,
    colBox.marginEnd,
  )

  child.computed.left =
    left !== null
      ? ctx.style.border.left + left + rowBox.marginStart
      : right !== null
        ? width - ctx.style.border.right - right - rowBox.marginEnd - result.width
        : staticX
  child.computed.top =
    top !== null
      ? ctx.style.border.top + top + colBox.marginStart
      : bottom !== null
        ? height - ctx.style.border.bottom - bottom - colBox.marginEnd - result.height
        : staticY
}

function absoluteAxisConstraint(
  box: BoxModel,
  start: number | null,
  end: number | null,
  cbSize: number,
): SizeConstraint {
  const styled = definiteSize(box)
  if (styled !== null) return exactSize(styled + box.margin)
  if (start !== null && end !== null) {
    // The insets bound the margin box; the node's own margins shrink the border box.
    return exactSize(Math.max(0, cbSize - start - end) + box.margin)
  }
  const available = Math.max(0, cbSize - (start ?? 0) - (end ?? 0))
  return atMostSize(available + box.margin)
}

/**
 * Static position of an absolutely positioned child along one of the
 * container's flex axes, relative to the container's border box. It is where
 * the child would sit if it were the only flex item: main-axis static
 * position follows `justify-content`, cross-axis follows the container's
 * `align-items`.
 */
function staticPosition(
  ctx: Context,
  axisKind: 'main' | 'cross',
  outerSize: number,
  innerSize: number,
  marginStart: number,
  marginEnd: number,
): number {
  const free = innerSize - outerSize
  const pbStart = axisKind === 'main' ? ctx.mainBox.pbStart : ctx.crossBox.pbStart
  const reverse = axisKind === 'main' ? ctx.axes.mainFlow === 'reverse' : ctx.axes.wrapReverse
  const offset = axisKind === 'main'
    ? axisOffset(ctx.style.justifyContent, free)
    : crossStaticOffset(ctx, free)
  const inner = outerSize - marginStart - marginEnd
  const forward = pbStart + offset + marginStart
  if (reverse) return 2 * pbStart + innerSize - forward - inner + marginStart - marginEnd
  return forward
}

function axisOffset(justify: NodeStyle['justifyContent'], free: number): number {
  switch (justify) {
    case 'flex-start':
    case 'space-between':
      return 0
    case 'flex-end':
      return free
    case 'center':
    case 'space-around':
    case 'space-evenly':
      return free / 2
  }
}

function crossStaticOffset(ctx: Context, free: number): number {
  const align = alignOf(ctx.style, { ...ctx.style, alignSelf: 'auto' })
  switch (align) {
    case 'flex-start':
    case 'stretch':
      return 0
    case 'flex-end':
      return free
    case 'center':
      return free / 2
  }
}
