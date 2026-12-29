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

/** Result of the active search highlight; the session computes the matches. */
export type SearchHighlight = {
  readonly query: string
  readonly matchCount: number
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
  /** Last title set through the context; `null` means the terminal default. */
  readonly title: string | null
  setTitle(title: string | null): void
  /** Last cursor declared by a component; `null` hides the cursor. */
  readonly cursor: Cursor | null
  setCursor(cursor: Cursor | null): void
  readonly tabStatus: TabStatus | null
  setTabStatus(status: TabStatus | null): void
  readonly searchHighlight: SearchHighlight | null
  setSearchHighlight(query: string | null): void
  readonly alternateScreen: boolean
  setAlternateScreen(active: boolean): void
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
  /** Schedule `callback` every `delayMs`; returns a handle for `cancelInterval`. */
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
