/**
 * Create DOM elements and text nodes.
 *
 * Invariant: only `glyph-root`, `glyph-box` and `glyph-text` own a layout node;
 * the two text-style carriers (`glyph-virtual-text`, `glyph-link`) do not.
 * Every newly created node starts dirty.
 */
import {createLayoutNode, type LayoutNode} from '../layout/index.ts'
import type {DOMElement, ElementName, TextNode} from './types.ts'

function ownsLayout(name: ElementName): boolean {
  return name === 'glyph-root' || name === 'glyph-box' || name === 'glyph-text'
}

export function createElement(name: ElementName): DOMElement {
  const layout: LayoutNode | null = ownsLayout(name) ? createLayoutNode() : null
  return {
    nodeName: name,
    children: [],
    parent: null,
    layout,
    style: {},
    attributes: {},
    dirty: true,
  }
}

export function createText(text: string): TextNode {
  return {nodeName: '#text', nodeValue: text, parent: null}
}
