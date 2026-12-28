/**
 * Text nesting rules for host elements.
 *
 * Invariant: text strings live only inside a text context; only `glyph-text`
 * and `glyph-link` open one, `glyph-box` closes it, and a `glyph-text` nested
 * in a text context becomes the style carrier `glyph-virtual-text`.
 */
import type {ElementName} from '../dom/index.ts'

export type HostContext = {readonly isInsideText: boolean}

/** Host elements React may create; `glyph-root` is the container, never an element. */
export type HostElementName = Exclude<ElementName, 'glyph-root'>

const OUTSIDE_TEXT: HostContext = {isInsideText: false}

export function rootHostContext(): HostContext {
  return OUTSIDE_TEXT
}

export function childHostContext(parent: HostContext, type: string): HostContext {
  switch (type) {
    case 'glyph-box':
      return OUTSIDE_TEXT
    case 'glyph-text':
    case 'glyph-link':
      return parent.isInsideText && type === 'glyph-text' ? parent : {isInsideText: true}
    case 'glyph-root':
      throw rootElementError()
    default:
      throw unknownElementError(type)
  }
}

/** Validate placement and return the DOM element name for a React host type. */
export function resolveElementName(type: string, context: HostContext): HostElementName {
  switch (type) {
    case 'glyph-box':
      if (context.isInsideText) throw new Error("<Box> can't be nested inside <Text> component")
      return 'glyph-box'
    case 'glyph-text':
      return context.isInsideText ? 'glyph-virtual-text' : 'glyph-text'
    case 'glyph-link':
      if (!context.isInsideText) throw new Error('<Link> must be rendered inside <Text> component')
      return 'glyph-link'
    case 'glyph-root':
      throw rootElementError()
    default:
      throw unknownElementError(type)
  }
}

export function assertTextAllowed(text: string, context: HostContext): void {
  if (!context.isInsideText) {
    throw new Error(`Text string "${text}" must be rendered inside <Text> component`)
  }
}

function rootElementError(): Error {
  return new Error('glyph: <glyph-root> is created by the renderer and cannot be rendered as an element')
}

function unknownElementError(type: string): Error {
  return new Error(`glyph: unknown element type "${type}"; expected <Box>, <Text> or <Link>`)
}
