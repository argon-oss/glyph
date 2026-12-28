/**
 * The frame model: the value handed to serialization, flicker decisions and
 * phase timings.
 *
 * Invariants:
 * - A `Frame` is an immutable value: `screen` is the content of this frame,
 *   `viewport` is the terminal size the content is drawn into, `cursor` is
 *   in screen coordinates (0-based), and `clear` is the full-repaint reason
 *   chosen when the frame was built, or `null`.
 * - `emptyFrame` is the neutral starting value: a 0x0 screen, a visible
 *   cursor at the origin and no pending clear.
 */

import type {Size} from '../layout/index.ts'
import type {Patch, Screen} from '../screen/index.ts'
import {createScreen} from '../screen/index.ts'

export type FlickerReason = 'resize' | 'offscreen' | 'clear'

export type ClearReason = FlickerReason | 'first-frame'

export type Cursor = {
  readonly x: number
  readonly y: number
  readonly visible: boolean
}

export type Frame = {
  readonly screen: Screen
  readonly viewport: Size
  readonly cursor: Cursor
  readonly clear: ClearReason | null
}

/** The neutral frame: a 0x0 screen, a visible cursor at (0, 0), no clear. */
export function emptyFrame(viewport: Size): Frame {
  return {
    screen: createScreen(0, 0),
    viewport,
    cursor: {x: 0, y: 0, visible: true},
    clear: null,
  }
}

/**
 * Decide whether the terminal must be erased before `next` is drawn.
 *
 * - `undefined` previous frame -> `'first-frame'`: nothing has been painted
 *   yet, so the screen is cleared to start from a known state.
 * - Viewport width or height differs from the previous frame -> `'resize'`:
 *   the old frame occupied a different rectangle.
 * - Otherwise, if the previous frame's screen or the next frame's screen is
 *   larger than its viewport -> `'offscreen'`: content was clipped by the
 *   terminal, so the cells outside the viewport cannot be patched reliably.
 * - Otherwise `null`: the next frame is painted as patches over the old one.
 *
 * Precedence: `first-frame`, then `resize`, then `offscreen`.
 */
export function shouldClearScreen(
  prev: Frame | undefined,
  next: Omit<Frame, 'clear'>,
): ClearReason | null {
  if (prev === undefined) return 'first-frame'
  if (prev.viewport.width !== next.viewport.width || prev.viewport.height !== next.viewport.height) {
    return 'resize'
  }
  if (exceeds(prev.screen, prev.viewport) || exceeds(next.screen, next.viewport)) {
    return 'offscreen'
  }
  return null
}

/** Whether `screen` has cells outside `viewport` that cannot be addressed. */
function exceeds(screen: Screen, viewport: Size): boolean {
  return screen.height > viewport.height || screen.width > viewport.width
}

export type PhaseTimings = {
  readonly layout: number
  readonly render: number
  readonly diff: number
  readonly serialize: number
  readonly write: number
}

/**
 * Diagnostics of one frame. All timings are milliseconds; the frame layer
 * never measures time itself: the caller supplies the phase durations.
 */
export type FrameDiagnostics = {
  readonly timings: PhaseTimings
  readonly fullRepaint: boolean
  readonly clearReason: ClearReason | null
  readonly patches: number
  readonly cellsChanged: number
}

/**
 * Input to `frameDiagnostics`: timings plus the patches actually emitted.
 * The clear reason is derived from the `clear` patch in that list (as
 * composed by `planFrame`), never supplied separately, so diagnostics
 * cannot diverge from the bytes that were serialized.
 */
export type FrameDiagnosticsInput = {
  readonly timings: PhaseTimings
  readonly patches: readonly Patch[]
}
