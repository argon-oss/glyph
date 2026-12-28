/**
 * Focus state for a single terminal root.
 *
 * Invariants:
 * - `activeElement` is either null or a node attached to the root; disabling
 *   the manager freezes it and makes focus/blur/focus movement no-ops.
 *   `focus` refuses a node that is not attached to the root without any
 *   change: no blur, no events, and no history mutation.
 * - The focus history is a bounded (<= 32), duplicate-free list ordered oldest
 *   to newest; the active element is never in it. Re-focusing a node already
 *   in the history removes it from the history, because it becomes active.
 * - A focus transfer fires `blur` on the previous element (relatedTarget = new)
 *   then `focus` on the new element (relatedTarget = previous). The active
 *   element is updated before the events fire, so handlers observe the new
 *   state.
 * - Tabbable order is document order over elements with a numeric
 *   `tabIndex >= 0`, including the root itself, and does not descend into
 *   text nodes.
 */
import type {DOMElement} from '../dom/index.ts'
import {FocusEvent} from './event-types.ts'

export const MAX_FOCUS_STACK = 32

export type FocusEventDispatch = (target: DOMElement, event: FocusEvent) => boolean

export type FocusManagerOptions = {
  /** Deliver a focus/blur event to `target`; return false when prevented. */
  readonly dispatch: FocusEventDispatch
  /** The root the manager belongs to; used for attachment and tree walks. */
  readonly root: () => DOMElement
}

export type FocusManager = {
  activeElement(): DOMElement | null
  focus(node: DOMElement): void
  blur(): void
  focusNext(): void
  focusPrevious(): void
  handleClickFocus(node: DOMElement): void
  handleAutoFocus(node: DOMElement): void
  handleNodeRemoved(node: DOMElement): void
  enable(): void
  disable(): void
  isEnabled(): boolean
}

/** True when `node` is `root` or a descendant of it through parent links. */
export function isAttached(node: DOMElement, root: DOMElement): boolean {
  let current: DOMElement | null = node
  while (current !== null) {
    if (current === root) return true
    current = current.parent
  }
  return false
}

/** Tabbable elements under `root` in document order, root included first. */
export function collectTabbable(root: DOMElement): DOMElement[] {
  const result: DOMElement[] = []
  const visit = (node: DOMElement): void => {
    const tabIndex = node.attributes.tabIndex
    if (typeof tabIndex === 'number' && tabIndex >= 0) result.push(node)
    for (const child of node.children) {
      if (child.nodeName !== '#text') visit(child)
    }
  }
  visit(root)
  return result
}

export function createFocusManager(options: FocusManagerOptions): FocusManager {
  const {dispatch, root} = options
  let active: DOMElement | null = null
  let enabled = true
  let stack: DOMElement[] = []

  const remember = (node: DOMElement): void => {
    const existing = stack.indexOf(node)
    if (existing !== -1) stack.splice(existing, 1)
    stack.push(node)
    if (stack.length > MAX_FOCUS_STACK) stack.shift()
  }

  const focus = (node: DOMElement): void => {
    if (!enabled) return
    if (node === active) return
    if (!isAttached(node, root())) return
    const previous = active
    if (previous !== null) remember(previous)
    // The new active element must never stay in the history, even when it
    // was focused earlier and `blur` left it there.
    const existing = stack.indexOf(node)
    if (existing !== -1) stack.splice(existing, 1)
    active = node
    if (previous !== null) dispatch(previous, new FocusEvent('blur', node, previous))
    dispatch(node, new FocusEvent('focus', previous, node))
  }

  const blur = (): void => {
    if (!enabled || active === null) return
    const previous = active
    active = null
    dispatch(previous, new FocusEvent('blur', null, previous))
  }

  const move = (direction: 1 | -1): void => {
    if (!enabled) return
    const tabbable = collectTabbable(root())
    const count = tabbable.length
    if (count === 0) return
    const currentIndex = active === null ? -1 : tabbable.indexOf(active)
    const nextIndex =
      currentIndex === -1
        ? direction === 1
          ? 0
          : count - 1
        : (currentIndex + direction + count) % count
    const next = tabbable[nextIndex]
    if (next !== undefined) focus(next)
  }

  const handleNodeRemoved = (node: DOMElement): void => {
    const currentRoot = root()
    const subtree = (candidate: DOMElement): boolean =>
      candidate === node || isDescendantOrSelf(node, candidate)
    // Drop the removed subtree from the history and anything already detached.
    stack = stack.filter(candidate => !subtree(candidate) && isAttached(candidate, currentRoot))
    if (active === null) return
    // A removal is occupied when the active element is the removed node, a
    // descendant of it, or is no longer attached to the root (it was removed
    // as part of the subtree).
    if (active !== node && !isDescendantOrSelf(node, active) && isAttached(active, currentRoot)) return
    const removed = active
    active = null
    dispatch(removed, new FocusEvent('blur', null, removed))
    while (stack.length > 0) {
      const candidate = stack.pop()
      if (candidate !== undefined && isAttached(candidate, currentRoot)) {
        active = candidate
        dispatch(candidate, new FocusEvent('focus', removed, candidate))
        return
      }
    }
  }

  return {
    activeElement: () => active,
    focus,
    blur,
    focusNext: () => move(1),
    focusPrevious: () => move(-1),
    handleClickFocus: (node) => {
      if (typeof node.attributes.tabIndex === 'number') focus(node)
    },
    handleAutoFocus: (node) => {
      focus(node)
    },
    handleNodeRemoved,
    enable: () => {
      enabled = true
    },
    disable: () => {
      enabled = false
    },
    isEnabled: () => enabled,
  }
}

/** True when `node` is `ancestor` or lies below it through parent links. */
function isDescendantOrSelf(ancestor: DOMElement, node: DOMElement): boolean {
  let current: DOMElement | null = node
  while (current !== null) {
    if (current === ancestor) return true
    current = current.parent
  }
  return false
}
