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
export type {
  AttributeName,
  BorderSide,
  BorderStyle,
  BorderText,
  DOMElement,
  DOMNode,
  ElementAttributes,
  ElementName,
  ElementStyle,
  NodeName,
  TextNode,
  TextSegment,
  TextStyles,
} from './types.ts'
