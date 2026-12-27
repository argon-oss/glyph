/**
 * Rounds floating-point layout boxes to whole terminal cells.
 *
 * Invariants:
 * - Positions are rounded to the nearest cell; a node with a measure function
 *   (text) is rounded outward instead: its left/top are floored and its width
 *   and height are measured between a floored start edge and a ceiled end edge,
 *   so a fractional text box never loses a cell of content.
 * - Sizes of ordinary boxes are the difference of rounded absolute edges, so
 *   adjacent boxes never overlap or leave a gap because of independent
 *   rounding. Positions stay relative to the parent, as the engine produced
 *   them.
 * - The unrounded `computed` boxes are never modified.
 */
import type {LayoutBox, LayoutInternals} from './types.ts'

/** Values within this distance of a rounding boundary snap to it. */
const EPSILON = 1e-4

type Rounding = 'nearest' | 'ceil' | 'floor'

function roundTo(value: number, mode: Rounding): number {
  const nearest = Math.round(value)
  if (Math.abs(value - nearest) < EPSILON) return nearest
  switch (mode) {
    case 'nearest':
      return Math.floor(value + 0.5)
    case 'ceil':
      return Math.ceil(value)
    case 'floor':
      return Math.floor(value)
  }
}

type AxisRounding = {
  readonly position: number
  readonly size: number
}

function roundAxis(
  localPosition: number,
  localSize: number,
  absoluteStart: number,
  text: boolean,
): AxisRounding {
  if (!text) {
    const start = roundTo(absoluteStart, 'nearest')
    const end = roundTo(absoluteStart + localSize, 'nearest')
    return {position: roundTo(localPosition, 'nearest'), size: end - start}
  }
  const whole = Math.round(localSize)
  const integral = Math.abs(localSize - whole) < EPSILON
  const size = integral
    ? whole
    : roundTo(absoluteStart + localSize, 'ceil') - roundTo(absoluteStart, 'floor')
  return {position: roundTo(localPosition, 'floor'), size}
}

/** Fill the rounded box of every node in the subtree of `node`. */
export function roundTree(node: LayoutInternals, absoluteLeft: number, absoluteTop: number): void {
  const computed: LayoutBox = node.computed
  const rounded: LayoutBox = node.rounded
  const text = node.measure !== null
  const left = absoluteLeft + computed.left
  const top = absoluteTop + computed.top

  const horizontal = roundAxis(computed.left, computed.width, left, text)
  const vertical = roundAxis(computed.top, computed.height, top, text)
  rounded.left = horizontal.position
  rounded.width = horizontal.size
  rounded.top = vertical.position
  rounded.height = vertical.size

  for (const child of node.children) {
    roundTree(child, left, top)
  }
}
