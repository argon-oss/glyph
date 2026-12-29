/**
 * Exports only. Every consumer outside `dom/` imports from this file.
 */
export {
  clearDirty,
  createElement,
  createText,
  getAttribute,
  markDirty,
  setAttribute,
  setStyle,
  setTextNodeValue,
} from './element.ts'
export {appendChild, insertBefore, removeChild} from './tree.ts'
export {layoutText, plainText, textSegments} from './text.ts'
export {HANDLER_NAMES} from './types.ts'
export type {
  AttributeName,
  BorderSide,
  BorderStyle,
  BorderText,
  DOMElement,
  DOMHandler,
  DOMHandlers,
  DOMNode,
  ElementAttributes,
  ElementName,
  ElementStyle,
  HandlerName,
  NodeName,
  TextNode,
  TextSegment,
  TextStyles,
} from './types.ts'
