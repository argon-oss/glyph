/**
 * Hit testing over painted border-box rects.
 *
 * Invariants:
 * - A point lies in a rectangle iff `x <= col < x + width` and
 *   `y <= row < y + height` (inclusive top/left, exclusive bottom/right).
 * - Only the root call is guarded by bounds: a root without a rect, or a
 *   point outside the root rect, yields null. Descendants are searched
 *   whenever the root contains the point, even when an intermediate node's
 *   rect does not contain it, because paint renders children that overflow
 *   their parent and those painted cells must stay hittable.
 * - The deepest element containing the point wins; children are visited in
 *   reverse document order so later siblings painted on top win over earlier
 *   ones and over their parent.
 * - A non-root element without a rect was not painted (or is not rendered):
 *   it and its whole subtree are skipped.
 */
import type {DOMElement} from '../dom/index.ts'
import type {Rectangle} from '../layout/index.ts'

export function rectContains(rect: Rectangle, col: number, row: number): boolean {
  return col >= rect.x && col < rect.x + rect.width && row >= rect.y && row < rect.y + rect.height
}

export function hitTest(
  root: DOMElement,
  rects: ReadonlyMap<DOMElement, Rectangle>,
  col: number,
  row: number,
): DOMElement | null {
  const bounds = rects.get(root)
  if (bounds === undefined || !rectContains(bounds, col, row)) return null
  return search(root, bounds, rects, col, row)
}

/**
 * Deepest hit in `node`'s subtree, or `node` itself when its rect contains
 * the point and no descendant does. Descendants are searched regardless of
 * whether `node`'s rect contains the point, so a painted child that
 * overflows its parent is found through a parent that misses the point.
 * Children without a rect are skipped with their whole subtree.
 */
function search(
  node: DOMElement,
  bounds: Rectangle,
  rects: ReadonlyMap<DOMElement, Rectangle>,
  col: number,
  row: number,
): DOMElement | null {
  for (let index = node.children.length - 1; index >= 0; index--) {
    const child = node.children[index]
    if (child === undefined || child.nodeName === '#text') continue
    const childBounds = rects.get(child)
    if (childBounds === undefined) continue
    const hit = search(child, childBounds, rects, col, row)
    if (hit !== null) return hit
  }
  return rectContains(bounds, col, row) ? node : null
}
