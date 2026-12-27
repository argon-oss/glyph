/**
 * The layout layer's public surface.
 *
 * Geometry values and helpers, the flexbox style vocabulary, the `LayoutNode`
 * seam and its default implementation. Nothing outside this file is public.
 */
export {
  addEdges,
  clamp,
  clampRect,
  edges,
  resolveEdges,
  unionRect,
  withinBounds,
  ZERO_EDGES,
  type Edges,
  type Point,
  type Rectangle,
  type Size,
} from './geometry.ts'

export {
  LayoutAlign,
  LayoutDisplay,
  LayoutEdge,
  LayoutFlexDirection,
  LayoutGutter,
  LayoutJustify,
  LayoutMeasureMode,
  LayoutOverflow,
  LayoutPositionType,
  LayoutWrap,
  type LayoutBasis,
  type LayoutDimension,
  type LayoutInset,
  type LayoutMeasureFunc,
  type LayoutMeasureResult,
  type LayoutNode,
  type LayoutPercent,
  type LayoutStyle,
} from './types.ts'

import {LayoutNodeImpl} from './node.ts'
import type {LayoutNode} from './types.ts'

/**
 * Create a layout node: an empty `column` container with no flexing, no gaps
 * and no insets. It belongs to no parent and has no measure function.
 */
export function createLayoutNode(): LayoutNode {
  return new LayoutNodeImpl()
}
