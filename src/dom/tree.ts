/**
 * Tree mutation for the DOM.
 *
 * Invariants:
 * - A node has at most one parent; insertion into a new parent detaches it from
 *   the old one first, so moving a subtree keeps exactly one parent link.
 * - `parent.layout.children` mirrors the DOM children that own a layout node,
 *   in document order with the same insertion index.
 * - A `glyph-text` element can only contain text, `glyph-virtual-text` and
 *   `glyph-link` children; inserting a layout-owning child is rejected before
 *   any mutation, so a failed insertion leaves the whole tree unchanged.
 * - No cycles: an ancestor cannot become a child of its own descendant.
 * - Every structural change marks the inserted or removed subtree dirty along
 *   its ancestor chain.
 */
import type {DOMElement, DOMNode} from './types.ts'
import {elementState, textState} from './state.ts'
import {markDirty} from './element.ts'

function setParent(node: DOMNode, parent: DOMElement | null): void {
  if (node.nodeName === '#text') textState(node).parent = parent
  else elementState(node).parent = parent
}

function isDescendant(ancestor: DOMElement, node: DOMNode): boolean {
  let current: DOMElement | null = node.nodeName === '#text' ? node.parent : node
  while (current !== null) {
    if (current === ancestor) return true
    current = current.parent
  }
  return false
}

function layoutIndexBefore(parent: DOMElement, before: DOMNode): number {
  let index = 0
  for (const child of parent.children) {
    if (child === before) return index
    if (child.nodeName !== '#text' && child.layout !== null) index++
  }
  throw new Error('insertBefore: reference node is not a child of parent')
}

function detach(node: DOMNode): void {
  const oldParent = node.parent
  if (oldParent === null) return
  const state = elementState(oldParent)
  const index = state.children.indexOf(node)
  if (index === -1) throw new Error('Detached node is missing from its parent')
  state.children.splice(index, 1)
  if (node.nodeName !== '#text' && node.layout !== null && oldParent.layout !== null) {
    oldParent.layout.removeChild(node.layout)
  }
  setParent(node, null)
  markDirty(oldParent)
}

function assertInsertable(parent: DOMElement, child: DOMNode): void {
  if (parent.nodeName !== 'glyph-text') return
  if (child.nodeName === '#text' || child.layout === null) return
  throw new Error(
    'Cannot insert a layout element into glyph-text: a glyph-text element can only contain text, glyph-virtual-text and glyph-link',
  )
}

function insert(parent: DOMElement, child: DOMNode, before: DOMNode | null): void {
  assertInsertable(parent, child)
  if (child === before) return
  if (child.nodeName !== '#text' && isDescendant(child, parent)) {
    throw new Error('Cannot insert an ancestor into its own descendant')
  }
  detach(child)
  const beforeIndex = before === null ? -1 : layoutIndexBefore(parent, before)
  const state = elementState(parent)
  const domIndex = before === null
    ? state.children.length
    : state.children.indexOf(before)
  state.children.splice(domIndex, 0, child)
  if (child.nodeName !== '#text' && child.layout !== null && parent.layout !== null) {
    parent.layout.insertChild(child.layout, beforeIndex === -1 ? parent.layout.getChildCount() : beforeIndex)
  }
  setParent(child, parent)
  markDirty(child)
}

export function appendChild(parent: DOMElement, child: DOMNode): void {
  insert(parent, child, null)
}

export function insertBefore(parent: DOMElement, child: DOMNode, before: DOMNode): void {
  if (before.parent !== parent) {
    throw new Error('insertBefore: reference node is not a child of parent')
  }
  insert(parent, child, before)
}

export function removeChild(parent: DOMElement, child: DOMNode): void {
  if (child.parent !== parent) {
    throw new Error('removeChild: node is not a child of parent')
  }
  detach(child)
  markDirty(parent)
}
