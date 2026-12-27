/**
 * Frame diagnostics: derived counts and flags from caller-provided timings
 * and patches. No timers run in this module.
 *
 * Invariants:
 * - `cellsChanged` is the number of terminal cells covered by text patches:
 *   the sum of `stringWidth(patch.text)`, so a wide cluster counts as two
 *   cells and a multi-cell run counts each column once.
 * - `patches` is the length of the patch list, all patch kinds included.
 * - `fullRepaint` is true exactly when a clear reason is present.
 * - Timings are passed through unchanged; the caller measures them.
 */

import {stringWidth} from '../text/index.ts'
import type {FrameDiagnostics, FrameDiagnosticsInput} from './model.ts'

/** Diagnostics of one frame from the caller's timings and emitted patches. */
export function frameDiagnostics(input: FrameDiagnosticsInput): FrameDiagnostics {
  let cellsChanged = 0
  for (const patch of input.patches) {
    if (patch.type === 'text') cellsChanged += stringWidth(patch.text)
  }
  return {
    timings: input.timings,
    fullRepaint: input.clearReason !== null,
    clearReason: input.clearReason,
    patches: input.patches.length,
    cellsChanged,
  }
}
