/**
 * Frame diagnostics: derived counts and flags from caller-provided timings
 * and patches. No timers run in this module.
 *
 * Invariants:
 * - `cellsChanged` is the number of terminal cells covered by text patches:
 *   the sum of `stringWidth(patch.text)`, so a wide cluster counts as two
 *   cells and a multi-cell run counts each column once.
 * - `patches` is the length of the patch list, all patch kinds included.
 * - `clearReason` is derived from the `clear` patch in the list (`null`
 *   when there is none; `planFrame` emits at most one, first), and
 *   `fullRepaint` is true exactly when it is present — diagnostics always
 *   describe the patches that were actually serialized.
 * - Timings are passed through unchanged; the caller measures them.
 */

import {stringWidth} from '../text/index.ts'
import type {ClearReason, FrameDiagnostics, FrameDiagnosticsInput} from './model.ts'

/** Diagnostics of one frame from the caller's timings and emitted patches. */
export function frameDiagnostics(input: FrameDiagnosticsInput): FrameDiagnostics {
  let cellsChanged = 0
  let clearReason: ClearReason | null = null
  for (const patch of input.patches) {
    if (patch.type === 'text') cellsChanged += stringWidth(patch.text)
    else if (patch.type === 'clear' && clearReason === null) clearReason = patch.reason
  }
  return {
    timings: input.timings,
    fullRepaint: clearReason !== null,
    clearReason,
    patches: input.patches.length,
    cellsChanged,
  }
}
