/**
 * Tiny DOM/rect/screen builders shared by the input tests.
 */
import {appendChild, createElement, createText, setAttribute, setStyle, type DOMElement} from '../../src/dom/index.ts'
import type {Rectangle} from '../../src/layout/index.ts'

export function element(name: 'glyph-root' | 'glyph-box' | 'glyph-text', ...children: DOMElement[]): DOMElement {
  const node = createElement(name)
  for (const child of children) appendChild(node, child)
  return node
}

export function root(...children: DOMElement[]): DOMElement {
  return element('glyph-root', ...children)
}

export function box(...children: DOMElement[]): DOMElement {
  return element('glyph-box', ...children)
}

export function text(content: string): DOMElement {
  const node = createElement('glyph-text')
  appendChild(node, createText(content))
  return node
}

export function tabbable(node: DOMElement, tabIndex: number): DOMElement {
  setAttribute(node, 'tabIndex', tabIndex)
  return node
}

export function autoFocus(node: DOMElement): DOMElement {
  setAttribute(node, 'autoFocus', true)
  return node
}

export function rect(x: number, y: number, width: number, height: number): Rectangle {
  return {x, y, width, height}
}

export function rects(...entries: [DOMElement, Rectangle][]): Map<DOMElement, Rectangle> {
  return new Map(entries)
}

export {setAttribute, setStyle}
