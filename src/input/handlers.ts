/**
 * Handler lookup seam for the dispatcher.
 *
 * Invariant: handlers live on the DOM element's `handlers` attribute, keyed
 * by the prop names the renderer accepts. The DOM stores them opaquely
 * because it sits below `input`; `defaultHandlerLookup` is the one place that
 * narrows a stored function to its typed `InputHandlers` field, and the
 * dispatcher uses it whenever no explicit lookup is supplied. An explicit
 * `handlers` option to `createDispatcher` replaces the lookup entirely.
 */
import {HANDLER_NAMES} from '../dom/index.ts'
import type {DOMElement} from '../dom/index.ts'
import type {ClickEvent, FocusEvent, InputPasteEvent, KeyboardEvent, WheelEvent} from './event-types.ts'

export type InputHandlers = {
  onClick?: (event: ClickEvent) => void
  onKeyDown?: (event: KeyboardEvent) => void
  onKeyDownCapture?: (event: KeyboardEvent) => void
  onFocus?: (event: FocusEvent) => void
  onFocusCapture?: (event: FocusEvent) => void
  onBlur?: (event: FocusEvent) => void
  onBlurCapture?: (event: FocusEvent) => void
  onPaste?: (event: InputPasteEvent) => void
  onPasteCapture?: (event: InputPasteEvent) => void
  onMouseEnter?: () => void
  onMouseLeave?: () => void
  onWheel?: (event: WheelEvent) => void
}

export type HandlerLookup = (element: DOMElement) => InputHandlers | undefined

/**
 * Read the handlers stored on an element.
 *
 * The renderer rejects non-function values, so a stored function is
 * assignable to the matching typed `InputHandlers` field without a cast.
 * Reading copies the known keys into a fresh map keyed by `InputHandlers`
 * names (exhaustive over `HANDLER_NAMES` at compile time); an element
 * without stored handlers yields `undefined`.
 */
export function defaultHandlerLookup(element: DOMElement): InputHandlers | undefined {
  const stored = element.attributes.handlers
  if (stored === undefined) return undefined
  const handlers: InputHandlers = {}
  for (const name of HANDLER_NAMES) {
    const handler = stored[name]
    if (handler !== undefined) handlers[name] = handler
  }
  return handlers
}
