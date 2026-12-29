/**
 * Public vocabulary of the layout layer: style enums, the measure-function
 * contract and the declarative style input. Internal style and state records
 * used by the engine live here too so that the engine and the node share one
 * definition of a node.
 *
 * Invariants:
 * - Every enum-like constant is a frozen value map; its derived type is the
 *   union of its values and switches over it are exhaustive.
 * - A `NodeStyle` holds only resolved, validated values: lengths are `Length`
 *   records, never NaN or "unset" sentinels.
 * - `LayoutInternals` is the engine's view of a node; it is not exported from
 *   the layer's public entry point.
 */
import type {Edges} from './geometry.ts'

export const LayoutEdge = {
  All: 'all',
  Horizontal: 'horizontal',
  Vertical: 'vertical',
  Left: 'left',
  Right: 'right',
  Top: 'top',
  Bottom: 'bottom',
  Start: 'start',
  End: 'end',
} as const
export type LayoutEdge = (typeof LayoutEdge)[keyof typeof LayoutEdge]

export const LayoutGutter = {
  All: 'all',
  Column: 'column',
  Row: 'row',
} as const
export type LayoutGutter = (typeof LayoutGutter)[keyof typeof LayoutGutter]

export const LayoutDisplay = {
  Flex: 'flex',
  None: 'none',
} as const
export type LayoutDisplay = (typeof LayoutDisplay)[keyof typeof LayoutDisplay]

export const LayoutFlexDirection = {
  Row: 'row',
  RowReverse: 'row-reverse',
  Column: 'column',
  ColumnReverse: 'column-reverse',
} as const
export type LayoutFlexDirection =
  (typeof LayoutFlexDirection)[keyof typeof LayoutFlexDirection]

export const LayoutAlign = {
  Auto: 'auto',
  Stretch: 'stretch',
  FlexStart: 'flex-start',
  Center: 'center',
  FlexEnd: 'flex-end',
} as const
export type LayoutAlign = (typeof LayoutAlign)[keyof typeof LayoutAlign]

export const LayoutJustify = {
  FlexStart: 'flex-start',
  Center: 'center',
  FlexEnd: 'flex-end',
  SpaceBetween: 'space-between',
  SpaceAround: 'space-around',
  SpaceEvenly: 'space-evenly',
} as const
export type LayoutJustify = (typeof LayoutJustify)[keyof typeof LayoutJustify]

export const LayoutWrap = {
  NoWrap: 'nowrap',
  Wrap: 'wrap',
  WrapReverse: 'wrap-reverse',
} as const
export type LayoutWrap = (typeof LayoutWrap)[keyof typeof LayoutWrap]

export const LayoutPositionType = {
  Relative: 'relative',
  Absolute: 'absolute',
} as const
export type LayoutPositionType =
  (typeof LayoutPositionType)[keyof typeof LayoutPositionType]

export const LayoutOverflow = {
  Visible: 'visible',
  Hidden: 'hidden',
  Scroll: 'scroll',
} as const
export type LayoutOverflow = (typeof LayoutOverflow)[keyof typeof LayoutOverflow]

export const LayoutMeasureMode = {
  Undefined: 'undefined',
  Exactly: 'exactly',
  AtMost: 'at-most',
} as const
export type LayoutMeasureMode =
  (typeof LayoutMeasureMode)[keyof typeof LayoutMeasureMode]

/** Size reported by a measure function, in content-box cells. */
export type LayoutMeasureResult = {
  readonly width: number
  readonly height: number
}

/**
 * Content measurement of a leaf node. `width`/`height` are the available
 * content-box sizes and are `undefined` exactly when the mode is
 * `LayoutMeasureMode.Undefined`. The result excludes padding and border.
 */
export type LayoutMeasureFunc = (
  width: number | undefined,
  widthMode: LayoutMeasureMode,
  height: number | undefined,
  heightMode: LayoutMeasureMode,
) => LayoutMeasureResult

/** A percentage of the relevant reference box, spelled `"50%"`. */
export type LayoutPercent = `${number}%`

/** A sizing input: cells, a percentage of the parent content box, or auto. */
export type LayoutDimension = number | LayoutPercent | 'auto'

/** A `flex-basis` input: a size or intrinsic content. */
export type LayoutBasis = LayoutDimension | 'content'

/** A positioning inset: cells or a percentage of the containing block. */
export type LayoutInset = number | LayoutPercent | 'auto'

/** A resolved sizing input. Percentages stay symbolic until resolved. */
export type Length =
  | {readonly kind: 'auto'}
  | {readonly kind: 'points'; readonly value: number}
  | {readonly kind: 'percent'; readonly value: number}

/** `flex-basis` adds `content` on top of the ordinary lengths. */
export type FlexBasis = Length | {readonly kind: 'content'}

/**
 * Declarative style input accepted by `LayoutNode.setStyle`. Every property is
 * optional; omitted properties keep their current value. Shorthand properties
 * (`margin`, `marginX`, `marginY`, `padding*`, `border*`, `gap`) are applied
 * before the side-specific ones, so `margin: 1, marginTop: 2` yields a top
 * margin of 2.
 */
export type LayoutStyle = {
  readonly flexDirection?: LayoutFlexDirection
  readonly flexWrap?: LayoutWrap
  readonly alignItems?: Exclude<LayoutAlign, 'auto'>
  readonly alignSelf?: LayoutAlign
  readonly justifyContent?: LayoutJustify
  readonly flexGrow?: number
  readonly flexShrink?: number
  readonly flexBasis?: LayoutBasis
  readonly width?: LayoutDimension
  readonly height?: LayoutDimension
  /** Border-box width / height ratio; derives the one axis that is not definite. */
  readonly aspectRatio?: number
  readonly minWidth?: LayoutDimension
  readonly minHeight?: LayoutDimension
  readonly maxWidth?: LayoutDimension
  readonly maxHeight?: LayoutDimension
  readonly margin?: number
  readonly marginX?: number
  readonly marginY?: number
  readonly marginTop?: number
  readonly marginRight?: number
  readonly marginBottom?: number
  readonly marginLeft?: number
  readonly padding?: number
  readonly paddingX?: number
  readonly paddingY?: number
  readonly paddingTop?: number
  readonly paddingRight?: number
  readonly paddingBottom?: number
  readonly paddingLeft?: number
  readonly border?: number
  readonly borderX?: number
  readonly borderY?: number
  readonly borderTop?: number
  readonly borderRight?: number
  readonly borderBottom?: number
  readonly borderLeft?: number
  readonly gap?: number
  readonly rowGap?: number
  readonly columnGap?: number
  readonly position?: LayoutPositionType
  readonly top?: LayoutInset
  readonly right?: LayoutInset
  readonly bottom?: LayoutInset
  readonly left?: LayoutInset
  readonly display?: LayoutDisplay
  readonly overflow?: LayoutOverflow
}

/** Physical axis of the box model. `row` is horizontal, `column` vertical. */
export type PhysicalAxis = 'row' | 'column'

/** Mutable, fully-resolved style of one node. Defaults are Yoga's defaults. */
export type NodeStyle = {
  flexDirection: LayoutFlexDirection
  flexWrap: LayoutWrap
  alignItems: LayoutAlign
  alignSelf: LayoutAlign
  justifyContent: LayoutJustify
  flexGrow: number
  flexShrink: number
  flexBasis: FlexBasis
  width: Length
  height: Length
  /** Width / height ratio for the border box, or null when unset. */
  aspectRatio: number | null
  minWidth: Length
  minHeight: Length
  maxWidth: Length
  maxHeight: Length
  margin: Edges
  padding: Edges
  border: Edges
  rowGap: number
  columnGap: number
  positionType: LayoutPositionType
  top: Length
  right: Length
  bottom: Length
  left: Length
  display: LayoutDisplay
  overflow: LayoutOverflow
}

/** A box relative to its parent's border box, in cells. */
export type LayoutBox = {
  left: number
  top: number
  width: number
  height: number
}

/** What the flex engine needs to read and write on a node. */
export interface LayoutInternals {
  readonly style: NodeStyle
  readonly children: readonly LayoutInternals[]
  readonly measure: LayoutMeasureFunc | null
  /** Raw (unrounded) box produced by the engine, relative to the parent. */
  readonly computed: LayoutBox
  /** Integer cell box exposed by the computed getters. */
  readonly rounded: LayoutBox
}

/**
 * The public seam of the layout layer: a mutable tree node with style
 * setters, a stateless `calculateLayout`, and computed getters. An alternative
 * engine can implement this interface and be swapped in.
 */
export interface LayoutNode {
  // Tree
  insertChild(child: LayoutNode, index: number): void
  removeChild(child: LayoutNode): void
  getChildCount(): number
  getParent(): LayoutNode | null

  // Layout computation
  /** Lay out the tree under the given available size; either axis may be omitted. */
  calculateLayout(width?: number, height?: number): void
  setMeasureFunc(fn: LayoutMeasureFunc): void
  unsetMeasureFunc(): void
  /** No-op: layout is stateless and recomputes from styles on every call. */
  markDirty(): void

  // Computed values, in whole cells; zero before the first calculateLayout.
  getComputedLeft(): number
  getComputedTop(): number
  getComputedWidth(): number
  getComputedHeight(): number
  getComputedBorder(edge: LayoutEdge): number
  getComputedPadding(edge: LayoutEdge): number

  // Declarative style input; omitted properties keep their current values.
  setStyle(style: LayoutStyle): void
  /** Restore every style property to its default (fresh column container). */
  resetStyle(): void

  // Style setters: one per flexbox property.
  setWidth(value: number): void
  setWidthPercent(value: number): void
  setWidthAuto(): void
  setHeight(value: number): void
  setHeightPercent(value: number): void
  setHeightAuto(): void
  setAspectRatio(value: number): void
  setMinWidth(value: number): void
  setMinWidthPercent(value: number): void
  setMinHeight(value: number): void
  setMinHeightPercent(value: number): void
  setMaxWidth(value: number): void
  setMaxWidthPercent(value: number): void
  setMaxHeight(value: number): void
  setMaxHeightPercent(value: number): void
  setFlexDirection(direction: LayoutFlexDirection): void
  setFlexGrow(value: number): void
  setFlexShrink(value: number): void
  setFlexBasis(value: number): void
  setFlexBasisPercent(value: number): void
  setFlexBasisAuto(): void
  setFlexBasisContent(): void
  setFlexWrap(wrap: LayoutWrap): void
  setAlignItems(align: LayoutAlign): void
  setAlignSelf(align: LayoutAlign): void
  setJustifyContent(justify: LayoutJustify): void
  setDisplay(display: LayoutDisplay): void
  getDisplay(): LayoutDisplay
  setPositionType(type: LayoutPositionType): void
  setPosition(edge: LayoutEdge, value: number): void
  setPositionPercent(edge: LayoutEdge, value: number): void
  setPositionAuto(edge: LayoutEdge): void
  setOverflow(overflow: LayoutOverflow): void
  getOverflow(): LayoutOverflow
  setMargin(edge: LayoutEdge, value: number): void
  setPadding(edge: LayoutEdge, value: number): void
  setBorder(edge: LayoutEdge, value: number): void
  setGap(gutter: LayoutGutter, value: number): void

  // Lifecycle
  free(): void
  freeRecursive(): void
}

const AUTO_LENGTH: Length = {kind: 'auto'}

/** A fresh zero inset record (never shared between nodes). */
export function zeroEdges(): Edges {
  return {top: 0, right: 0, bottom: 0, left: 0}
}

/** A fresh default style: column, nowrap, stretch, no flexing. */
export function defaultNodeStyle(): NodeStyle {
  return {
    flexDirection: LayoutFlexDirection.Column,
    flexWrap: LayoutWrap.NoWrap,
    alignItems: LayoutAlign.Stretch,
    alignSelf: LayoutAlign.Auto,
    justifyContent: LayoutJustify.FlexStart,
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: AUTO_LENGTH,
    width: AUTO_LENGTH,
    height: AUTO_LENGTH,
    aspectRatio: null,
    minWidth: AUTO_LENGTH,
    minHeight: AUTO_LENGTH,
    maxWidth: AUTO_LENGTH,
    maxHeight: AUTO_LENGTH,
    margin: zeroEdges(),
    padding: zeroEdges(),
    border: zeroEdges(),
    rowGap: 0,
    columnGap: 0,
    positionType: LayoutPositionType.Relative,
    top: AUTO_LENGTH,
    right: AUTO_LENGTH,
    bottom: AUTO_LENGTH,
    left: AUTO_LENGTH,
    display: LayoutDisplay.Flex,
    overflow: LayoutOverflow.Visible,
  }
}
