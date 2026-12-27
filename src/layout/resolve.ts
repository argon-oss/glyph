/**
 * Length resolution and box-model queries along one physical axis.
 *
 * Invariants:
 * - `null` means "no definite value": an `auto` length, or a percentage with
 *   no definite reference. Callers pick the fallback (auto sizing, zero inset);
 *   nothing silently becomes zero here.
 * - A size constraint is a budget for a node's *margin box*: its own margins
 *   are subtracted before the border box is sized. Percentage lengths resolve
 *   against the parent's content box on the same axis.
 * - Minimum bounds win over maximum bounds, and both are floored at the
 *   padding-and-border extent: a border box is never smaller than its own
 *   padding and border.
 */
import type {Edges} from './geometry.ts'
import type {Length, NodeStyle, PhysicalAxis} from './types.ts'

/** How a node's size along one axis is determined. */
export type SizingMode = 'exact' | 'at-most' | 'undefined'

/**
 * A size budget for a node's margin box. `value` counts the node's margins,
 * border, padding and content; `at-most` with a negative budget yields zero
 * content.
 */
export type SizeConstraint = {
  readonly mode: SizingMode
  readonly value: number
}

/** No budget: the node is sized purely by its style and content. */
export const UNCONSTRAINED: SizeConstraint = {mode: 'undefined', value: 0}

/** Size the margin box to exactly `value`. */
export function exactSize(value: number): SizeConstraint {
  return {mode: 'exact', value}
}

/** Allow the margin box to be at most `value`; content may be smaller. */
export function atMostSize(value: number): SizeConstraint {
  return {mode: 'at-most', value}
}

/** Percentage reference sizes; `null` on an axis means "indefinite". */
export type OwnerRef = {
  readonly width: number | null
  readonly height: number | null
}

/** Resolve a length against its percentage reference; `null` = not definite. */
export function resolveLength(length: Length, reference: number | null): number | null {
  switch (length.kind) {
    case 'auto':
      return null
    case 'points':
      return length.value
    case 'percent':
      return reference === null ? null : (length.value / 100) * reference
  }
}

/** Width or height of a box along a physical axis. */
export function extent(box: {readonly width: number; readonly height: number}, axis: PhysicalAxis): number {
  return axis === 'row' ? box.width : box.height
}

/** Border-box extent of one side's padding plus border. */
function sidePaddingBorder(style: NodeStyle, axis: PhysicalAxis, edge: 'start' | 'end'): number {
  const side: keyof Edges =
    axis === 'row' ? (edge === 'start' ? 'left' : 'right') : edge === 'start' ? 'top' : 'bottom'
  return style.padding[side] + style.border[side]
}

/** Box-model values of one node along one physical axis. */
export type BoxModel = {
  readonly marginStart: number
  readonly marginEnd: number
  readonly margin: number
  readonly pbStart: number
  readonly pbEnd: number
  readonly pb: number
  readonly min: number | null
  readonly max: number | null
  readonly styleSize: number | null
}

/** Resolve the box-model values of one node along `axis` against `ref`. */
export function boxModel(style: NodeStyle, axis: PhysicalAxis, ref: OwnerRef): BoxModel {
  const reference = axis === 'row' ? ref.width : ref.height
  const isRow = axis === 'row'
  const marginStart = isRow ? style.margin.left : style.margin.top
  const marginEnd = isRow ? style.margin.right : style.margin.bottom
  const pbStart = sidePaddingBorder(style, axis, 'start')
  const pbEnd = sidePaddingBorder(style, axis, 'end')
  return {
    marginStart,
    marginEnd,
    margin: marginStart + marginEnd,
    pbStart,
    pbEnd,
    pb: pbStart + pbEnd,
    min: resolveLength(isRow ? style.minWidth : style.minHeight, reference),
    max: resolveLength(isRow ? style.maxWidth : style.maxHeight, reference),
    styleSize: resolveLength(isRow ? style.width : style.height, reference),
  }
}

/** Clamp a border-box size into `[min, max]` (minimum wins) and floor at padding+border. */
export function clampToBounds(value: number, box: BoxModel): number {
  const capped = Math.min(value, box.max ?? Number.POSITIVE_INFINITY)
  const floored = Math.max(capped, box.min ?? Number.NEGATIVE_INFINITY)
  return Math.max(floored, box.pb)
}

/**
 * Border-box size of a node whose own style gives a definite size on `axis`,
 * clamped by its min/max bounds, or `null` when the size is auto or an
 * unresolvable percentage.
 */
export function definiteSize(box: BoxModel): number | null {
  return box.styleSize === null ? null : clampToBounds(box.styleSize, box)
}

/**
 * Border-box size of a node when its constraint or style makes `axis`
 * definite, clamped into `[min, max]` and floored at padding+border; `null`
 * when the axis is content-sized. An exact constraint wins over style.
 */
export function fixedBorder(constraint: SizeConstraint, box: BoxModel): number | null {
  if (constraint.mode === 'exact') return clampToBounds(constraint.value - box.margin, box)
  return definiteSize(box)
}

/**
 * Derive the missing border-box axis from `style.aspectRatio` (width / height).
 * One pass: the definite axis is kept, the missing axis is derived and clamped
 * into its own min/max bounds and padding-and-border floor; the definite axis
 * is not revisited after that clamp. Both definite means explicit sizes win;
 * neither definite means the ratio has no effect and content decides.
 */
export function applyAspectRatio(
  style: NodeStyle,
  rowBox: BoxModel,
  colBox: BoxModel,
  width: number | null,
  height: number | null,
): {width: number | null; height: number | null} {
  const ratio = style.aspectRatio
  if (ratio === null) return {width, height}
  if (width !== null && height === null) {
    return {width, height: clampToBounds(ratio === 0 ? 0 : width / ratio, colBox)}
  }
  if (height !== null && width === null) {
    return {width: clampToBounds(height * ratio, rowBox), height}
  }
  return {width, height}
}

/**
 * Inner (content-box) extent available under a constraint, clamped into the
 * node's min/max bounds and floored at zero. `null` when the constraint is
 * undefined.
 */
export function innerAvailable(constraint: SizeConstraint, box: BoxModel): number | null {
  if (constraint.mode === 'undefined') return null
  const raw = constraint.value - box.margin - box.pb
  const upper = (box.max ?? Number.POSITIVE_INFINITY) - box.pb
  const lower = Math.max(0, (box.min ?? Number.NEGATIVE_INFINITY) - box.pb)
  return Math.max(Math.min(raw, upper), lower)
}
