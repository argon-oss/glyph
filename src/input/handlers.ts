/**
 * Handler lookup seam for the dispatcher.
 *
 * The DOM layer stores no handler fields; the component/renderer slice will
 * supply a lookup that maps an element to its handlers. Until then the
 * dispatcher's default lookup returns `undefined` for every element and
 * focus, hit testing and selection work from attributes and tree structure.
 */
import type {DOMElement} from '../dom/index.ts'
import type {ClickEvent, FocusEvent, InputPasteEvent, KeyboardEvent} from './event-types.ts'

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
}

export type HandlerLookup = (element: DOMElement) => InputHandlers | undefined
