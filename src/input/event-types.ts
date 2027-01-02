/**
 * Application-level event objects delivered to `InputHandlers`.
 *
 * Invariants:
 * - Every event is a glyph-owned object, never a DOM global; it carries a
 *   `target`, the node currently handling it (`currentTarget`) and an
 *   `eventPhase` that the dispatcher updates around each handler call.
 * - Propagation and default prevention are monotonic flags: `stopPropagation`,
 *   `stopImmediatePropagation` and `preventDefault` can only turn on, never off.
 * - `defaultPrevented` is read-only; callers observe it through the dispatcher
 *   result or the event object itself.
 */
import type {DOMElement} from '../dom/index.ts'

export type EventPhase = 'none' | 'capturing' | 'target' | 'bubbling'

/** Fields and controls shared by every dispatched event. */
export class DispatchEvent<TType extends string> {
  readonly type: TType
  readonly target: DOMElement
  currentTarget: DOMElement
  eventPhase: EventPhase = 'none'
  private propagationStopped = false
  private immediateStopped = false
  private prevented = false

  constructor(type: TType, target: DOMElement) {
    this.type = type
    this.target = target
    this.currentTarget = target
  }

  get defaultPrevented(): boolean {
    return this.prevented
  }

  stopPropagation(): void {
    this.propagationStopped = true
  }

  stopImmediatePropagation(): void {
    this.immediateStopped = true
    this.propagationStopped = true
  }

  isPropagationStopped(): boolean {
    return this.propagationStopped
  }

  isImmediatePropagationStopped(): boolean {
    return this.immediateStopped
  }

  preventDefault(): void {
    this.prevented = true
  }
}

/**
 * A left-button click: press and release landed on the same hit-tested target.
 * `localCol`/`localRow` are relative to the rect of the node currently
 * handling the event, so they change as the event bubbles.
 */
export class ClickEvent extends DispatchEvent<'click'> {
  readonly col: number
  readonly row: number
  localCol: number
  localRow: number
  readonly cellIsBlank: boolean

  constructor(col: number, row: number, cellIsBlank: boolean, target: DOMElement) {
    super('click', target)
    this.col = col
    this.row = row
    this.localCol = col
    this.localRow = row
    this.cellIsBlank = cellIsBlank
  }
}

/**
 * A key press routed to the focused element (or the root).
 *
 * `key` mapping from the parser's `KeyEvent`:
 * - a named key (`KeyEvent.name !== null`) maps to its name: `'up'`,
 *   `'return'`, `'escape'`, `'tab'`, `'space'`, `'f1'`, ...
 * - a control byte U+0001..U+001A maps to its lowercase letter, so ctrl+c
 *   is `key: 'c'` with `ctrl: true` whether the parser delivered the letter
 *   directly or the raw control byte;
 * - any other text maps to the literal text.
 */
export class KeyboardEvent extends DispatchEvent<'keydown'> {
  readonly key: string
  readonly ctrl: boolean
  readonly shift: boolean
  readonly meta: boolean
  readonly super: boolean
  readonly eventType: 1 | 2 | 3

  constructor(
    key: string,
    modifiers: {readonly ctrl: boolean; readonly shift: boolean; readonly meta: boolean; readonly super: boolean},
    eventType: 1 | 2 | 3,
    target: DOMElement,
  ) {
    super('keydown', target)
    this.key = key
    this.ctrl = modifiers.ctrl
    this.shift = modifiers.shift
    this.meta = modifiers.meta
    this.super = modifiers.super
    this.eventType = eventType
  }
}

export type WheelDirection = 'up' | 'down' | 'left' | 'right'

const WHEEL_DELTAS: Readonly<Record<WheelDirection, number>> = {
  up: -3,
  down: 3,
  left: -3,
  right: 3,
}

/**
 * A wheel tick over the hit-tested element. `col`/`row` are painted-screen
 * coordinates; `localCol`/`localRow` are relative to the rect of the node
 * currently handling the event, so they change as the event bubbles.
 * `delta` is the conventional row count (one wheel tick has one-line deltas).
 */
export class WheelEvent extends DispatchEvent<'wheel'> {
  readonly wheel: WheelDirection
  readonly col: number
  readonly row: number
  localCol: number
  localRow: number
  readonly delta: number

  constructor(wheel: WheelDirection, col: number, row: number, target: DOMElement) {
    super('wheel', target)
    this.wheel = wheel
    this.col = col
    this.row = row
    this.localCol = col
    this.localRow = row
    this.delta = WHEEL_DELTAS[wheel]
  }
}

/** Focus transfer event: `blur` on the previous element, `focus` on the new one. */
export class FocusEvent extends DispatchEvent<'focus' | 'blur'> {
  readonly relatedTarget: DOMElement | null

  constructor(type: 'focus' | 'blur', relatedTarget: DOMElement | null, target: DOMElement) {
    super(type, target)
    this.relatedTarget = relatedTarget
  }
}

/**
 * A bracketed paste delivered to the focused element (or the root).
 *
 * Named `InputPasteEvent` because the parser layer already exports the raw
 * `PasteEvent` shape (`{type: 'paste', text}`) as part of `InputEvent`.
 */
export class InputPasteEvent extends DispatchEvent<'paste'> {
  readonly text: string

  constructor(text: string, target: DOMElement) {
    super('paste', target)
    this.text = text
  }
}
