/**
 * Element creation, dirty propagation, styles and attributes.
 *
 * Invariant: dirty is set on every actual change and on all ancestors, so a
 * consumer can clear it at the root after a frame. Value-equal changes are
 * no-ops and never dirty the tree.
 */
import {createLayoutNode, LayoutEdge, type LayoutNode} from '../layout/index.ts'
import type {BorderSide, DOMElement, DOMNode, ElementAttributes, ElementName, ElementStyle, TextNode} from './types.ts'
import {elementState, textState} from './state.ts'
import {deepEqual} from './equality.ts'
import {measure} from './text.ts'

const BORDER_SIDES: readonly {readonly side: BorderSide; readonly edge: LayoutEdge}[] = [
  {side: 'top', edge: LayoutEdge.Top},
  {side: 'right', edge: LayoutEdge.Right},
  {side: 'bottom', edge: LayoutEdge.Bottom},
  {side: 'left', edge: LayoutEdge.Left},
]

function ownsLayout(name: ElementName): boolean {
  return name === 'glyph-root' || name === 'glyph-box' || name === 'glyph-text'
}

export function createElement(name: ElementName): DOMElement {
  const layout: LayoutNode | null = ownsLayout(name) ? createLayoutNode() : null
  const element: DOMElement = {
    nodeName: name,
    children: [],
    parent: null,
    layout,
    style: {},
    attributes: {},
    dirty: true,
  }
  if (name === 'glyph-text' && layout !== null) {
    layout.setMeasureFunc((width, widthMode) => measure(element, width, widthMode))
  }
  return element
}

export function createText(text: string): TextNode {
  return {nodeName: '#text', nodeValue: text, parent: null}
}

export function markDirty(node: DOMNode): void {
  let current: DOMElement | null = node.nodeName === '#text' ? node.parent : node
  while (current !== null) {
    elementState(current).dirty = true
    current = current.parent
  }
  if (node.nodeName === '#text') return
  elementState(node).dirty = true
}

export function clearDirty(root: DOMElement): boolean {
  const state = elementState(root)
  const wasDirty = state.dirty
  state.dirty = false
  for (const child of root.children) {
    if (child.nodeName !== '#text') clearDirty(child)
  }
  return wasDirty
}

export function setAttribute<K extends keyof ElementAttributes>(
  element: DOMElement,
  name: K,
  value: ElementAttributes[K] | undefined,
): void {
  const state = elementState(element)
  if (deepEqual(state.attributes[name], value)) return
  const attributes: Record<string, unknown> = {...state.attributes}
  if (value === undefined) delete attributes[name]
  else attributes[name] = value
  state.attributes = attributes as ElementAttributes
  markDirty(element)
}

export function getAttribute<K extends keyof ElementAttributes>(
  element: DOMElement,
  name: K,
): ElementAttributes[K] | undefined {
  return element.attributes[name]
}

export function setTextNodeValue(node: TextNode, text: string): void {
  const state = textState(node)
  if (state.nodeValue === text) return
  state.nodeValue = text
  markDirty(node)
}

// Invariant: when both `style.border` and `style.layout.border` are present, the decoration owns every side not disabled by `borderSides` (setting it to 1), while a side with `borderSides[side] === false` keeps the explicit `layout.border` value for that side.
function applyLayoutStyle(layout: LayoutNode, style: ElementStyle): void {
  layout.resetStyle()
  if (style.layout !== undefined) layout.setStyle(style.layout)
  if (style.border !== undefined) {
    for (const {side, edge} of BORDER_SIDES) {
      if (style.borderSides?.[side] !== false) layout.setBorder(edge, 1)
    }
  }
}

export function setStyle(element: DOMElement, style: ElementStyle): void {
  const state = elementState(element)
  if (deepEqual(state.style, style)) return
  const layout = element.layout
  if (layout !== null) {
    try {
      applyLayoutStyle(layout, style)
    } catch (error) {
      applyLayoutStyle(layout, state.style)
      throw error
    }
  }
  state.style = structuredClone(style)
  markDirty(element)
}
