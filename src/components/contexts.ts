/**
 * React contexts that connect components and hooks to the session layer.
 *
 * Invariants:
 * - Contexts are the only channel from the React-facing layers to the
 *   terminal. No component or hook touches a process global, a stream or a
 *   timer; the session supplies every value through these contexts.
 * - Every context defaults to `null`, and every consumer throws a
 *   `glyph: <name> must be used within a glyph app` error when its provider
 *   is missing. There are no silent defaults.
 */
import {createContext} from 'react'
import type {InputEvent} from '../input/index.ts'
import type {Size} from '../layout/index.ts'
import type {Cursor} from '../frame/index.ts'
import type {Color} from '../termio/index.ts'
import type {DOMElement} from '../dom/index.ts'

/** Application lifecycle controls exposed to components and hooks. */
export type AppContextValue = {
  /** Leave the app; a supplied error is reported through the exit path. */
  exit(error?: Error): void
}

/** Structural view of the input stream; the session owns the real stream. */
export type StdinHandle = {
  readonly isTTY?: boolean
}

export type StdinContextValue = {
  readonly stdin: StdinHandle
  readonly isRawModeSupported: boolean
  readonly isRawModeEnabled: boolean
  /**
   * Request raw mode. The session reference-counts concurrent active
   * `useInput` subscriptions, so one hook disabling raw mode never turns it
   * off for another.
   */
  setRawMode(enabled: boolean): void
  /** Subscribe to normalized input events; returns an unsubscribe function. */
  subscribe(listener: (event: InputEvent) => void): () => void
}

/** Structural view of the output stream; the session owns the real stream. */
export type StdoutHandle = {
  readonly isTTY?: boolean
}

export type StdoutContextValue = {
  readonly stdout: StdoutHandle
  write(data: string): void
}

/** Snapshot of the terminal text selection. */
export type SelectionContextValue = {
  readonly text: string
  readonly hasSelection: boolean
  clear(): void
}

export type TerminalFocus = 'focused' | 'blurred'

/**
 * OSC 21337 tab status. Each field is tristate, matching the termio action:
 * absent leaves the field unchanged, `null` clears it, a value sets it.
 */
export type TabStatus = {
  readonly indicator?: Color | null
  readonly status?: string | null
  readonly statusColor?: Color | null
}

/**
 * Painted border-box metrics of an element in absolute screen coordinates.
 * All-zero until the element is painted; a clipped-away or unmounted element
 * reports zeros.
 */
export type BoxMetrics = {
  readonly width: number
  readonly height: number
  readonly left: number
  readonly top: number
}

/** Result of the active search highlight; the session computes the matches. */
export type SearchHighlight = {
  readonly query: string
  readonly matchCount: number
}

/**
 * One owner's claim on a terminal-state slot (title, cursor, tab status,
 * search highlight, alternate screen). Claims are ordered by the tree-position
 * rank passed to the claim method (`nextOrder()`): the live claim with the
 * highest rank owns the slot, so a mounted descendant overrides its ancestor
 * and a later sibling overrides an earlier one. A claim's value is what the
 * context exposes while it is the top claim, and `release` hands the slot back
 * to the highest remaining claim, or to the base value when no claim remains.
 * `update` replaces only this claim's value; it never changes the order or
 * touches another owner's claim.
 */
export type TerminalClaim<T> = {
  /** Replace this claim's value; takes effect in the context when the claim is on top. */
  update(value: T): void
  /** Remove this claim; idempotent. Restores the top remaining claim or the base. */
  release(): void
}

export type TerminalContextValue = {
  /** Current terminal size in cells; a new value on every resize. */
  readonly viewport: Size
  /**
   * Current terminal focus. Read on demand by `useTerminalFocus` through
   * `subscribeFocus`, so a provider may expose it through a getter.
   */
  readonly focus: TerminalFocus
  subscribeFocus(listener: (focus: TerminalFocus) => void): () => void
  /**
   * Allocate the next tree-position rank for a claim; strictly increasing.
   * Owners allocate a rank during render so an ancestor's rank is lower than
   * its descendants' even though React runs the ancestor's effect last.
   */
  nextOrder(): number
  /** Last title set through the context; `null` means the terminal default. */
  readonly title: string | null
  /** Claim the window title at `order`; the highest live order owns it. */
  claimTitle(title: string | null, order: number): TerminalClaim<string | null>
  /** Last cursor declared by a component; `null` hides the cursor. */
  readonly cursor: Cursor | null
  /** Claim the declared cursor at `order`; the highest live order owns it. */
  claimCursor(cursor: Cursor | null, order: number): TerminalClaim<Cursor | null>
  readonly tabStatus: TabStatus | null
  /** Claim the tab status at `order`; the highest live order owns it. */
  claimTabStatus(status: TabStatus | null, order: number): TerminalClaim<TabStatus | null>
  readonly searchHighlight: SearchHighlight | null
  /** Claim the search query at `order`; the highest live order owns it. */
  claimSearchHighlight(query: string | null, order: number): TerminalClaim<string | null>
  readonly alternateScreen: boolean
  /** Claim the alternate-screen flag at `order`; the highest live order owns it. */
  claimAlternateScreen(active: boolean, order: number): TerminalClaim<boolean>
  /**
   * Subscribe to painted-metrics changes. The session notifies after a paint
   * whose rects changed, never for an unchanged paint.
   */
  subscribeMetrics(listener: () => void): () => void
  /** Painted metrics of `element` from the same rects used for hit testing; zeros when unpainted. */
  getMetrics(element: DOMElement | null): BoxMetrics
}

/**
 * Timer and frame scheduler owned by the session. Hooks in the hooks layer
 * may not call timers directly, so they request them here; tests supply a
 * manual clock with the same shape.
 */
export type TimingContextValue = {
  /** Schedule `callback` after `delayMs`; returns a handle for `cancelTimeout`. */
  scheduleTimeout(callback: () => void, delayMs: number): number
  cancelTimeout(handle: number): void
  /** Schedule `callback` every `delayMs`; returns a handle for `cancelInterval`. `delayMs` is a finite non-negative number. */
  scheduleInterval(callback: () => void, delayMs: number): number
  cancelInterval(handle: number): void
  /** Schedule `callback` for the next frame; it receives the frame timestamp in milliseconds. */
  requestAnimationFrame(callback: (timestampMs: number) => void): number
  cancelAnimationFrame(handle: number): void
}

export const AppContext = createContext<AppContextValue | null>(null)
export const StdinContext = createContext<StdinContextValue | null>(null)
export const StdoutContext = createContext<StdoutContextValue | null>(null)
export const SelectionContext = createContext<SelectionContextValue | null>(null)
export const TerminalContext = createContext<TerminalContextValue | null>(null)
export const TimingContext = createContext<TimingContextValue | null>(null)
