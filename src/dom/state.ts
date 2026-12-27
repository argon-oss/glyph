/**
 * Mutable internal view of DOM nodes.
 *
 * The public `DOMElement` type exposes readonly structural fields; only the
 * `dom/` layer owns the right to mutate them. `elementState` is the single
 * boundary where the readonly public view is narrowed back to the owner's view.
 */
import type {DOMElement, DOMNode, ElementAttributes, ElementName, ElementStyle, TextNode} from './types.ts'

export type ElementState = {
  readonly nodeName: ElementName
  readonly children: DOMNode[]
  parent: DOMElement | null
  readonly layout: DOMElement['layout']
  style: ElementStyle
  attributes: ElementAttributes
  dirty: boolean
}

export type TextState = {
  readonly nodeName: '#text'
  nodeValue: string
  parent: DOMElement | null
}

export function elementState(element: DOMElement): ElementState {
  return element as ElementState
}

export function textState(node: TextNode): TextState {
  return node
}
