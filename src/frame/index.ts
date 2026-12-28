/**
 * Public surface of the frame layer: the frame value, flicker decisions,
 * ANSI serialization and frame diagnostics.
 *
 * Everything outside this layer imports from this file only.
 */

export {
  emptyFrame,
  shouldClearScreen,
  type ClearReason,
  type Cursor,
  type FlickerReason,
  type Frame,
  type FrameDiagnostics,
  type FrameDiagnosticsInput,
  type PhaseTimings,
} from './model.ts'
export {serializeFrame} from './serialize.ts'
export {planFrame, type FramePlan} from './plan.ts'
export {frameDiagnostics} from './diagnostics.ts'
export {paint, type Painted} from './paint.ts'
export type {Patch} from '../screen/index.ts'
