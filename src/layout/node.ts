/**
 * `LayoutNodeImpl`: the mutable tree node behind the `LayoutNode` interface.
 *
 * Invariants:
 * - A node has at most one parent and never contains itself; `insertChild`
 *   and `removeChild` reject violations with an `Error` before mutating.
 * - Every style mutation goes through `applyStyle`, so invalid input throws
 *   before any field changes.
 * - Layout is stateless: `calculateLayout` recomputes the whole subtree from
 *   styles and measure functions. `markDirty` has no cache to invalidate.
 * - A freed node throws on every subsequent use. `free()` detaches the node
 *   and releases its children without freeing them; `freeRecursive()` frees
 *   the whole subtree.
 * - Computed getters return whole cells (the rounded box); they are 0 before
 *   the first `calculateLayout`.
 */
import type {Edges} from './geometry.ts'
import {layoutNode} from './flex.ts'
import {roundTree} from './round.ts'
import {boxModel, definiteSize, exactSize, resolveLength, UNCONSTRAINED, type SizeConstraint} from './resolve.ts'
import {applyStyle} from './style.ts'
import {
  defaultNodeStyle,
  LayoutDisplay,
  type LayoutAlign,
  type LayoutBox,
  type LayoutEdge as LayoutEdgeType,
  type LayoutFlexDirection,
  type LayoutGutter,
  type LayoutInternals,
  type LayoutJustify,
  type LayoutMeasureFunc,
  type LayoutNode,
  type LayoutOverflow,
  type LayoutPositionType,
  type LayoutStyle,
  type LayoutWrap,
  type Length,
  type NodeStyle,
} from './types.ts'

function finite(value: number, property: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${property}: expected a finite number, got ${value}`)
  }
  return value
}

function nonNegative(value: number, property: string): number {
  finite(value, property)
  if (value < 0) {
    throw new RangeError(`${property}: expected a non-negative number, got ${value}`)
  }
  return value
}

function percentText(value: number, property: string): `${number}%` {
  return `${finite(value, property)}%`
}

type Side = 'top' | 'right' | 'bottom' | 'left'

const EDGE_SIDES: Record<LayoutEdgeType, readonly Side[]> = {
  all: ['top', 'right', 'bottom', 'left'],
  horizontal: ['left', 'right'],
  vertical: ['top', 'bottom'],
  left: ['left'],
  start: ['left'],
  right: ['right'],
  end: ['right'],
  top: ['top'],
  bottom: ['bottom'],
}

function positionPatch(
  edge: LayoutEdgeType,
  value: number | `${number}%` | 'auto',
): Partial<Record<Side, number | `${number}%` | 'auto'>> {
  const patch: Partial<Record<Side, number | `${number}%` | 'auto'>> = {}
  for (const side of EDGE_SIDES[edge]) patch[side] = value
  return patch
}

function insetPatch(
  prefix: 'margin' | 'padding' | 'border',
  edge: LayoutEdgeType,
  value: number,
  property: string,
): LayoutStyle {
  const amount = nonNegative(value, property)
  switch (edge) {
    case 'all':
      return {[prefix]: amount}
    case 'horizontal':
      return {[`${prefix}X`]: amount}
    case 'vertical':
      return {[`${prefix}Y`]: amount}
    case 'left':
    case 'start':
      return {[`${prefix}Left`]: amount}
    case 'right':
    case 'end':
      return {[`${prefix}Right`]: amount}
    case 'top':
      return {[`${prefix}Top`]: amount}
    case 'bottom':
      return {[`${prefix}Bottom`]: amount}
  }
}

/** Sum, for the edge selectors that name more than one side, or the side value. */
function edgeValue(edges: Edges, edge: LayoutEdgeType): number {
  switch (edge) {
    case 'all':
      return edges.top + edges.right + edges.bottom + edges.left
    case 'horizontal':
      return edges.left + edges.right
    case 'vertical':
      return edges.top + edges.bottom
    case 'left':
    case 'start':
      return edges.left
    case 'right':
    case 'end':
      return edges.right
    case 'top':
      return edges.top
    case 'bottom':
      return edges.bottom
  }
}

function relativeOffset(start: Length, end: Length, reference: number | null): number {
  const startValue = resolveLength(start, reference)
  if (startValue !== null) return startValue
  const endValue = resolveLength(end, reference)
  return endValue === null ? 0 : -endValue
}

/** Mutable node implementing the public `LayoutNode` and the engine's view. */
export class LayoutNodeImpl implements LayoutNode, LayoutInternals {
  readonly style: NodeStyle = defaultNodeStyle()
  readonly children: LayoutNodeImpl[] = []
  readonly computed: LayoutBox = {left: 0, top: 0, width: 0, height: 0}
  readonly rounded: LayoutBox = {left: 0, top: 0, width: 0, height: 0}
  private parentNode: LayoutNodeImpl | null = null
  private measureFunc: LayoutMeasureFunc | null = null
  private freed = false

  // -- Engine view -----------------------------------------------------------

  get measure(): LayoutMeasureFunc | null {
    return this.measureFunc
  }

  // -- Tree -------------------------------------------------------------------

  insertChild(child: LayoutNode, index: number): void {
    this.assertAlive()
    const node = asImpl(child, 'insertChild')
    node.assertAlive()
    if (!Number.isInteger(index) || index < 0 || index > this.children.length) {
      throw new RangeError(`insertChild: index ${index} is out of range 0..${this.children.length}`)
    }
    if (node.parentNode !== null) {
      throw new Error('insertChild: child already has a parent; remove it first')
    }
    if (this.measureFunc !== null) {
      throw new Error('insertChild: a node with a measure function cannot have children')
    }
    if (node === this || node.isAncestorOf(this)) {
      throw new Error('insertChild: a node cannot contain itself')
    }
    node.parentNode = this
    this.children.splice(index, 0, node)
  }

  removeChild(child: LayoutNode): void {
    this.assertAlive()
    const node = asImpl(child, 'removeChild')
    const index = this.children.indexOf(node)
    if (index === -1) {
      throw new Error('removeChild: node is not a child of this parent')
    }
    this.children.splice(index, 1)
    node.parentNode = null
  }

  getChildCount(): number {
    this.assertAlive()
    return this.children.length
  }

  getParent(): LayoutNode | null {
    this.assertAlive()
    return this.parentNode
  }

  private isAncestorOf(node: LayoutNodeImpl): boolean {
    let current: LayoutNodeImpl | null = node
    while (current !== null) {
      if (current === this) return true
      current = current.parentNode
    }
    return false
  }

  // -- Layout computation --------------------------------------------------------

  calculateLayout(width?: number, height?: number): void {
    this.assertAlive()
    const widthShape = boxModel(this.style, 'row', {width: width ?? null, height: height ?? null})
    const heightShape = boxModel(this.style, 'column', {width: width ?? null, height: height ?? null})
    // A definite style size wins over the caller's available size on the root,
    // as it does for a child whose parent sized it from its own style.
    const definiteWidth = definiteSize(widthShape)
    const definiteHeight = definiteSize(heightShape)
    const widthBudget = definiteWidth !== null ? definiteWidth + widthShape.margin : width
    const heightBudget = definiteHeight !== null ? definiteHeight + heightShape.margin : height
    const widthConstraint: SizeConstraint =
      widthBudget === undefined ? UNCONSTRAINED : exactSize(nonNegative(widthBudget, 'calculateLayout.width'))
    const heightConstraint: SizeConstraint =
      heightBudget === undefined ? UNCONSTRAINED : exactSize(nonNegative(heightBudget, 'calculateLayout.height'))
    const referenceWidth = width === undefined ? null : width
    const referenceHeight = height === undefined ? null : height

    layoutNode(this, widthConstraint, heightConstraint, {width: referenceWidth, height: referenceHeight}, true)

    // The root has no parent to place it: its position is its own margin plus
    // the relative insets, resolved against the available size.
    this.computed.left =
      this.style.margin.left + relativeOffset(this.style.left, this.style.right, referenceWidth)
    this.computed.top =
      this.style.margin.top + relativeOffset(this.style.top, this.style.bottom, referenceHeight)
    roundTree(this, 0, 0)
  }

  setMeasureFunc(fn: LayoutMeasureFunc): void {
    this.assertAlive()
    if (this.children.length > 0) {
      throw new Error('setMeasureFunc: a node with children cannot have a measure function')
    }
    if (typeof fn !== 'function') {
      throw new TypeError('setMeasureFunc: expected a function')
    }
    this.measureFunc = fn
  }

  unsetMeasureFunc(): void {
    this.assertAlive()
    this.measureFunc = null
  }

  markDirty(): void {
    this.assertAlive()
  }

  // -- Computed values -------------------------------------------------------------

  getComputedLeft(): number {
    this.assertAlive()
    return this.rounded.left
  }

  getComputedTop(): number {
    this.assertAlive()
    return this.rounded.top
  }

  getComputedWidth(): number {
    this.assertAlive()
    return this.rounded.width
  }

  getComputedHeight(): number {
    this.assertAlive()
    return this.rounded.height
  }

  getComputedBorder(edge: LayoutEdgeType): number {
    this.assertAlive()
    return edgeValue(this.style.border, edge)
  }

  getComputedPadding(edge: LayoutEdgeType): number {
    this.assertAlive()
    return edgeValue(this.style.padding, edge)
  }

  // -- Style input --------------------------------------------------------------------

  setStyle(style: LayoutStyle): void {
    this.assertAlive()
    applyStyle(this.style, style)
  }

  resetStyle(): void {
    this.assertAlive()
    Object.assign(this.style, defaultNodeStyle())
  }

  // -- Style setters -------------------------------------------------------------------

  setWidth(value: number): void {
    this.apply({width: nonNegative(value, 'setWidth')})
  }

  setWidthPercent(value: number): void {
    this.apply({width: percentText(value, 'setWidthPercent')})
  }

  setWidthAuto(): void {
    this.apply({width: 'auto'})
  }

  setHeight(value: number): void {
    this.apply({height: nonNegative(value, 'setHeight')})
  }

  setHeightPercent(value: number): void {
    this.apply({height: percentText(value, 'setHeightPercent')})
  }

  setHeightAuto(): void {
    this.apply({height: 'auto'})
  }

  setAspectRatio(value: number): void {
    this.apply({aspectRatio: nonNegative(value, 'setAspectRatio')})
  }

  setMinWidth(value: number): void {
    this.apply({minWidth: nonNegative(value, 'setMinWidth')})
  }

  setMinWidthPercent(value: number): void {
    this.apply({minWidth: percentText(value, 'setMinWidthPercent')})
  }

  setMinHeight(value: number): void {
    this.apply({minHeight: nonNegative(value, 'setMinHeight')})
  }

  setMinHeightPercent(value: number): void {
    this.apply({minHeight: percentText(value, 'setMinHeightPercent')})
  }

  setMaxWidth(value: number): void {
    this.apply({maxWidth: nonNegative(value, 'setMaxWidth')})
  }

  setMaxWidthPercent(value: number): void {
    this.apply({maxWidth: percentText(value, 'setMaxWidthPercent')})
  }

  setMaxHeight(value: number): void {
    this.apply({maxHeight: nonNegative(value, 'setMaxHeight')})
  }

  setMaxHeightPercent(value: number): void {
    this.apply({maxHeight: percentText(value, 'setMaxHeightPercent')})
  }

  setFlexDirection(direction: LayoutFlexDirection): void {
    this.apply({flexDirection: direction})
  }

  setFlexGrow(value: number): void {
    this.apply({flexGrow: nonNegative(value, 'setFlexGrow')})
  }

  setFlexShrink(value: number): void {
    this.apply({flexShrink: nonNegative(value, 'setFlexShrink')})
  }

  setFlexBasis(value: number): void {
    this.apply({flexBasis: finite(value, 'setFlexBasis')})
  }

  setFlexBasisPercent(value: number): void {
    this.apply({flexBasis: percentText(value, 'setFlexBasisPercent')})
  }

  setFlexBasisAuto(): void {
    this.apply({flexBasis: 'auto'})
  }

  setFlexBasisContent(): void {
    this.apply({flexBasis: 'content'})
  }

  setFlexWrap(wrap: LayoutWrap): void {
    this.apply({flexWrap: wrap})
  }

  setAlignItems(align: LayoutAlign): void {
    if (align === 'auto') {
      throw new RangeError('setAlignItems: "auto" is not a valid items alignment')
    }
    this.apply({alignItems: align})
  }

  setAlignSelf(align: LayoutAlign): void {
    this.apply({alignSelf: align})
  }

  setJustifyContent(justify: LayoutJustify): void {
    this.apply({justifyContent: justify})
  }

  setDisplay(display: LayoutDisplay): void {
    this.apply({display})
  }

  getDisplay(): LayoutDisplay {
    this.assertAlive()
    return this.style.display
  }

  setPositionType(type: LayoutPositionType): void {
    this.apply({position: type})
  }

  setPosition(edge: LayoutEdgeType, value: number): void {
    this.apply(positionPatch(edge, finite(value, `setPosition.${edge}`)))
  }

  setPositionPercent(edge: LayoutEdgeType, value: number): void {
    this.apply(positionPatch(edge, percentText(value, `setPositionPercent.${edge}`)))
  }

  setPositionAuto(edge: LayoutEdgeType): void {
    this.apply(positionPatch(edge, 'auto'))
  }

  setOverflow(overflow: LayoutOverflow): void {
    this.apply({overflow})
  }

  getOverflow(): LayoutOverflow {
    this.assertAlive()
    return this.style.overflow
  }

  setMargin(edge: LayoutEdgeType, value: number): void {
    this.apply(insetPatch('margin', edge, value, `setMargin.${edge}`))
  }

  setPadding(edge: LayoutEdgeType, value: number): void {
    this.apply(insetPatch('padding', edge, value, `setPadding.${edge}`))
  }

  setBorder(edge: LayoutEdgeType, value: number): void {
    this.apply(insetPatch('border', edge, value, `setBorder.${edge}`))
  }

  setGap(gutter: LayoutGutter, value: number): void {
    const amount = nonNegative(value, `setGap.${gutter}`)
    switch (gutter) {
      case 'all':
        this.apply({gap: amount})
        return
      case 'row':
        this.apply({rowGap: amount})
        return
      case 'column':
        this.apply({columnGap: amount})
        return
    }
  }

  // -- Lifecycle ------------------------------------------------------------------------

  free(): void {
    this.assertAlive()
    if (this.parentNode !== null) {
      const index = this.parentNode.children.indexOf(this)
      if (index !== -1) this.parentNode.children.splice(index, 1)
      this.parentNode = null
    }
    for (const child of this.children) {
      child.parentNode = null
    }
    this.children.length = 0
    this.measureFunc = null
    this.freed = true
  }

  freeRecursive(): void {
    this.assertAlive()
    const nodes: LayoutNodeImpl[] = []
    const stack: LayoutNodeImpl[] = [this]
    while (stack.length > 0) {
      const node = stack.pop()
      if (node === undefined) break
      nodes.push(node)
      for (const child of node.children) stack.push(child)
    }
    for (const node of nodes) {
      if (!node.freed) node.free()
    }
  }

  private apply(patch: LayoutStyle): void {
    this.assertAlive()
    applyStyle(this.style, patch)
  }

  private assertAlive(): void {
    if (this.freed) {
      throw new Error('layout node has been freed')
    }
  }
}

function asImpl(node: LayoutNode, method: string): LayoutNodeImpl {
  if (!(node instanceof LayoutNodeImpl)) {
    throw new TypeError(`${method}: expected a node created by createLayoutNode()`)
  }
  return node
}
