/**
 * Public surface of the input layer: bytes -> normalized input events, plus
 * event dispatch, focus, hit testing and selection.
 *
 * Everything outside this layer imports from this file only.
 */

export type {
  InputEvent,
  InputParser,
  KeyEvent,
  KeyModifiers,
  KeyName,
  MouseEvent,
  PasteEvent,
  TerminalResponse,
} from './types.ts'
export {createInputParser} from './parser.ts'

export {
  ClickEvent,
  DispatchEvent,
  FocusEvent,
  InputPasteEvent,
  KeyboardEvent,
  WheelEvent,
  type EventPhase,
  type WheelDirection,
} from './event-types.ts'
export {defaultHandlerLookup} from './handlers.ts'
export type {HandlerLookup, InputHandlers} from './handlers.ts'
export {
  collectTabbable,
  createFocusManager,
  isAttached,
  MAX_FOCUS_STACK,
  type FocusEventDispatch,
  type FocusManager,
  type FocusManagerOptions,
} from './focus.ts'
export {hitTest, rectContains} from './hit-test.ts'
export {
  clearSelection,
  createSelectionState,
  extendSelection,
  finishSelection,
  getSelectedText,
  hasSelection,
  isCellSelected,
  selectLineAt,
  selectionBounds,
  selectWordAt,
  startSelection,
  updateSelection,
  type SelectionBounds,
  type SelectionPoint,
  type SelectionSpan,
  type SelectionState,
} from './selection.ts'
export {
  createDispatcher,
  keyOf,
  type DispatcherOptions,
  type DispatchResult,
  type DispatchStatus,
  type InputDispatcher,
} from './dispatcher.ts'
