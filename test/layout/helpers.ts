/**
 * Shared test helpers: build layout trees declaratively and read computed
 * boxes in whole cells.
 */
import {createLayoutNode, type LayoutNode, type LayoutStyle} from '../../src/layout/index.ts'

/** A node with an optional style and children appended in order. */
export function box(style: LayoutStyle = {}, children: readonly LayoutNode[] = []): LayoutNode {
  const node = createLayoutNode()
  node.setStyle(style)
  children.forEach((child, index) => node.insertChild(child, index))
  return node
}

/** A leaf with a measure function that reports a fixed size (text-like). */
export function text(
  width: number,
  height: number,
  style: LayoutStyle = {},
): LayoutNode {
  const node = box(style)
  node.setMeasureFunc((availableWidth, widthMode, _availableHeight, _heightMode) => {
    const measuredWidth = widthMode === 'undefined' || availableWidth === undefined
      ? width
      : Math.min(width, availableWidth)
    return {width: measuredWidth, height}
  })
  return node
}

export type Rect = {left: number; top: number; width: number; height: number}

/** The computed box of a node, in cells. */
export function rect(node: LayoutNode): Rect {
  return {
    left: node.getComputedLeft(),
    top: node.getComputedTop(),
    width: node.getComputedWidth(),
    height: node.getComputedHeight(),
  }
}

/** `[left, top, width, height]` — compact form for exact assertions. */
export function quad(node: LayoutNode): [number, number, number, number] {
  return [
    node.getComputedLeft(),
    node.getComputedTop(),
    node.getComputedWidth(),
    node.getComputedHeight(),
  ]
}
