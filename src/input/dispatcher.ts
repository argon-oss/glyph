/**
 * Routes normalized input events to the DOM tree.
 *
 * Invariants:
 * - Handlers are read only through the `HandlerLookup` seam. The default
 *   lookup reads the handlers stored on each element's `handlers` attribute
 *   (prop names accepted by the renderer); an explicit lookup replaces it.
 *   An element without handlers contributes nothing to propagation.
 * - Propagation order is capture root -> target, then bubble target -> root.
 *   `stopPropagation` ends delivery at the next node boundary,
 *   `stopImmediatePropagation` ends delivery at once, `preventDefault` is
 *   reflected in the result. Handler exceptions propagate to the caller, and
 *   `currentTarget`/`eventPhase` are reset to the target and `'none'` in a
 *   `finally` block, even when a handler throws.
 * - Keyboard and paste events target the focused element, or the root when
 *   nothing is focused. Tab / Shift+Tab (no ctrl, no meta) move focus only
 *   on a press (`eventType === 1`), after the keydown finishes without
 *   `preventDefault`; repeat and release events are dispatched to handlers
 *   but never move focus.
 * - A left-button click is a left press and a left release that hit-test to
 *   the same element. On click, the nearest ancestor with a numeric `tabIndex`
 *   is focused first, then a `ClickEvent` bubbles from the hit element with
 *   per-node local coordinates. A left press on a hit starts a selection,
 *   drags update its focus, and a release finishes it.
 * - Pointer moves diff the hovered-ancestor chain and call `onMouseEnter` /
 *   `onMouseLeave`; those do not bubble. Leave fires deepest (closest to the
 *   pointer) first and enter fires outermost first, both taken from the
 *   stored chain rather than set iteration order. The hovered chain is
 *   replaced only after every leave/enter callback succeeds, so a throwing
 *   handler leaves the previous hover state and a later move retries.
 * - Terminal responses are not dispatched; they are reported as `'response'`.
 *   Non-left mouse buttons are reported as `'ignored'`.
 * - A wheel event bubbles from the hit-tested element with per-node local
 *   coordinates, like a click, and changes neither focus nor selection.
 */
import type {DOMElement} from '../dom/index.ts'
import type {Rectangle} from '../layout/index.ts'
import {
  ClickEvent,
  InputPasteEvent,
  KeyboardEvent,
  WheelEvent,
  type DispatchEvent,
  type FocusEvent,
} from './event-types.ts'
import {createFocusManager, isAttached, type FocusManager} from './focus.ts'
import {defaultHandlerLookup, type HandlerLookup, type InputHandlers} from './handlers.ts'
import {hitTest} from './hit-test.ts'
import {
  clearSelection,
  createSelectionState,
  finishSelection,
  startSelection,
  updateSelection,
  type SelectionState,
} from './selection.ts'
import type {InputEvent, KeyEvent, MouseEvent} from './types.ts'

export type DispatchStatus = 'dispatched' | 'ignored' | 'response'

export type DispatchResult = {
  readonly status: DispatchStatus
  /** At least one handler ran for the event. */
  readonly handled: boolean
  /** A handler called `preventDefault`. */
  readonly defaultPrevented: boolean
}

export type DispatcherOptions = {
  readonly rects?: ReadonlyMap<DOMElement, Rectangle>
  readonly handlers?: HandlerLookup
  readonly focus?: FocusManager
  /** Selection state shared with the caller; a fresh one is created otherwise. */
  readonly selection?: SelectionState
  /** Whether the cell at (col, row) of the painted screen is blank. */
  readonly cellIsBlank?: (col: number, row: number) => boolean
}

export type InputDispatcher = {
  readonly focus: FocusManager
  readonly selection: SelectionState
  handle(event: InputEvent): DispatchResult
  /** Replace the painted border-box rects used for hit testing. */
  setRects(rects: ReadonlyMap<DOMElement, Rectangle>): void
}

type HandlerOf<E> = (handlers: InputHandlers) => ((event: E) => void) | undefined

const IGNORED: DispatchResult = {status: 'ignored', handled: false, defaultPrevented: false}
const RESPONSE: DispatchResult = {status: 'response', handled: false, defaultPrevented: false}

/**
 * Deliver `event` along the ancestor path of `target`. Capture handlers run
 * from the root down to the target, bubble handlers from the target up to the
 * root. Returns true when at least one handler ran.
 */
function propagate<E extends DispatchEvent<string>>(
  target: DOMElement,
  event: E,
  capture: HandlerOf<E>,
  bubble: HandlerOf<E>,
  lookup: HandlerLookup,
  prepare?: (node: DOMElement) => void,
): boolean {
  const path: DOMElement[] = []
  let current: DOMElement | null = target
  while (current !== null) {
    path.push(current)
    current = current.parent
  }
  // path is target -> root; capture runs root -> target.
  const ordered: {readonly node: DOMElement; readonly phase: 'capturing' | 'target' | 'bubbling'; readonly handler: (event: E) => void}[] = []
  for (let index = path.length - 1; index >= 0; index--) {
    const node = path[index]
    if (node === undefined) continue
    const handlers = lookup(node)
    if (handlers === undefined) continue
    const captureHandler = capture(handlers)
    if (captureHandler !== undefined) {
      ordered.push({node, phase: node === target ? 'target' : 'capturing', handler: captureHandler})
    }
  }
  for (let index = 0; index < path.length; index++) {
    const node = path[index]
    if (node === undefined) continue
    const handlers = lookup(node)
    if (handlers === undefined) continue
    const bubbleHandler = bubble(handlers)
    if (bubbleHandler !== undefined) {
      ordered.push({node, phase: node === target ? 'target' : 'bubbling', handler: bubbleHandler})
    }
  }

  let handled = false
  let previousNode: DOMElement | null = null
  try {
    for (const entry of ordered) {
      if (event.isImmediatePropagationStopped()) break
      if (event.isPropagationStopped() && entry.node !== previousNode) break
      event.currentTarget = entry.node
      event.eventPhase = entry.phase
      prepare?.(entry.node)
      handled = true
      entry.handler(event)
      previousNode = entry.node
    }
  } finally {
    event.currentTarget = event.target
    event.eventPhase = 'none'
  }
  return handled
}

function result(status: DispatchStatus, handled: boolean, defaultPrevented: boolean): DispatchResult {
  return {status, handled, defaultPrevented}
}

/**
 * The application key for a decoded key press: named keys keep their name,
 * control bytes U+0001..U+001A become the lowercase letter (ctrl+c -> 'c'),
 * and everything else is the literal text.
 */
export function keyOf(event: KeyEvent): string {
  if (event.name !== null) return event.name
  const text = event.text
  if (text === null) return ''
  const code = text.codePointAt(0)
  if (code !== undefined && code >= 1 && code <= 26) {
    return String.fromCodePoint(code + 96)
  }
  return text
}

function isTab(event: KeyboardEvent): boolean {
  return event.key === 'tab' && !event.ctrl && !event.meta
}

function mouseOnLeft(event: MouseEvent): boolean {
  return event.kind !== 'wheel' && event.button === 'left'
}

export function createDispatcher(root: DOMElement, options?: DispatcherOptions): InputDispatcher {
  let rects: ReadonlyMap<DOMElement, Rectangle> = options?.rects ?? new Map()
  const lookup: HandlerLookup = options?.handlers ?? defaultHandlerLookup
  const selection = options?.selection ?? createSelectionState()
  const isBlank = options?.cellIsBlank ?? (() => false)

  const focus: FocusManager =
    options?.focus ??
    createFocusManager({
      root: () => root,
      dispatch: (target, event) => dispatchFocus(target, event),
    })

  let pressTarget: DOMElement | null = null
  // Stored deepest-first (hit node upward) so leave order is deterministic
  // and does not depend on set iteration order.
  let hovered: DOMElement[] = []

  function dispatchFocus(target: DOMElement, event: FocusEvent): boolean {
    const capture: HandlerOf<FocusEvent> = event.type === 'focus' ? h => h.onFocusCapture : h => h.onBlurCapture
    const bubble: HandlerOf<FocusEvent> = event.type === 'focus' ? h => h.onFocus : h => h.onBlur
    propagate(target, event, capture, bubble, lookup)
    return !event.defaultPrevented
  }

  function dispatchKey(event: KeyEvent): DispatchResult {
    const target = focus.activeElement() ?? root
    const key = keyOf(event)
    const keyboard = new KeyboardEvent(key, event.modifiers, event.eventType, target)
    const handled = propagate(target, keyboard, h => h.onKeyDownCapture, h => h.onKeyDown, lookup)
    // Only a press moves focus: a kitty release or repeat must not cycle it.
    if (event.eventType === 1 && isTab(keyboard) && !keyboard.defaultPrevented) {
      if (keyboard.shift) focus.focusPrevious()
      else focus.focusNext()
    }
    return result('dispatched', handled, keyboard.defaultPrevented)
  }

  function dispatchPaste(text: string): DispatchResult {
    const target = focus.activeElement() ?? root
    const paste = new InputPasteEvent(text, target)
    const handled = propagate(target, paste, h => h.onPasteCapture, h => h.onPaste, lookup)
    return result('dispatched', handled, paste.defaultPrevented)
  }

  function nearestFocusable(node: DOMElement): DOMElement | null {
    let current: DOMElement | null = node
    while (current !== null) {
      if (typeof current.attributes.tabIndex === 'number') return current
      current = current.parent
    }
    return null
  }

  function dispatchClick(target: DOMElement, col: number, row: number): DispatchResult {
    const focusCandidate = nearestFocusable(target)
    if (focusCandidate !== null) focus.handleClickFocus(focusCandidate)
    const click = new ClickEvent(col, row, isBlank(col, row), target)
    const prepare = (node: DOMElement): void => {
      const bounds = rects.get(node)
      if (bounds === undefined) return
      click.localCol = col - bounds.x
      click.localRow = row - bounds.y
    }
    const handled = propagate(target, click, () => undefined, h => h.onClick, lookup, prepare)
    return result('dispatched', handled, click.defaultPrevented)
  }

  function dispatchWheel(event: MouseEvent): DispatchResult {
    if (event.wheel === null) return IGNORED
    const target = hitTest(root, rects, event.x, event.y)
    if (target === null) return IGNORED
    const wheelEvent = new WheelEvent(event.wheel, event.x, event.y, target)
    const prepare = (node: DOMElement): void => {
      const bounds = rects.get(node)
      if (bounds === undefined) return
      wheelEvent.localCol = event.x - bounds.x
      wheelEvent.localRow = event.y - bounds.y
    }
    const handled = propagate(target, wheelEvent, () => undefined, h => h.onWheel, lookup, prepare)
    return result('dispatched', handled, wheelEvent.defaultPrevented)
  }

  function updateHover(col: number, row: number): void {
    // Ancestor chain from the hit node upward, deepest first, filtered to
    // the nodes that carry an enter or leave handler.
    const nextChain: DOMElement[] = []
    let node: DOMElement | null = hitTest(root, rects, col, row)
    while (node !== null) {
      const handlers = lookup(node)
      if (handlers !== undefined && (handlers.onMouseEnter !== undefined || handlers.onMouseLeave !== undefined)) {
        nextChain.push(node)
      }
      node = node.parent
    }
    const next = new Set(nextChain)
    const previous = new Set(hovered)
    // `hovered` is stored deepest-first, so leaves fire closest to the
    // pointer first.
    for (const old of hovered) {
      if (!next.has(old) && isAttached(old, root)) lookup(old)?.onMouseLeave?.()
    }
    // Enters fire outermost-first: the reverse of the hit-upward chain.
    for (let index = nextChain.length - 1; index >= 0; index--) {
      const entered = nextChain[index]
      if (entered !== undefined && !previous.has(entered)) lookup(entered)?.onMouseEnter?.()
    }
    // Replace the hovered chain only after every callback succeeded: on a
    // throw the old chain stays and a later move retries the whole diff.
    hovered = nextChain
  }

  function handleMouse(event: MouseEvent): DispatchResult {
    switch (event.kind) {
      case 'press': {
        if (event.button !== 'left') return IGNORED
        const target = hitTest(root, rects, event.x, event.y)
        pressTarget = target
        if (target === null) {
          // A press outside every painted element drops any previous selection.
          if (selection.anchor !== null || selection.focus !== null) clearSelection(selection)
        } else {
          startSelection(selection, event.x, event.y)
        }
        return IGNORED
      }
      case 'drag': {
        if (!mouseOnLeft(event)) return IGNORED
        updateSelection(selection, event.x, event.y)
        return IGNORED
      }
      case 'release': {
        if (event.button !== 'left') return IGNORED
        const target = pressTarget
        pressTarget = null
        if (selection.isDragging) finishSelection(selection)
        if (target === null) return IGNORED
        const released = hitTest(root, rects, event.x, event.y)
        if (released !== target) return IGNORED
        return dispatchClick(target, event.x, event.y)
      }
      case 'move': {
        updateHover(event.x, event.y)
        return IGNORED
      }
      case 'wheel':
        return dispatchWheel(event)
    }
  }

  return {
    focus,
    selection,
    setRects(next) {
      rects = next
    },
    handle(event: InputEvent): DispatchResult {
      switch (event.type) {
        case 'key':
          return dispatchKey(event)
        case 'mouse':
          return handleMouse(event)
        case 'paste':
          return dispatchPaste(event.text)
        case 'response':
          return RESPONSE
      }
    },
  }
}
