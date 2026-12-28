/**
 * Text nesting rules for host elements.
 *
 * Invariant: text strings live only inside a text context; a `glyph-text`
 * outside one opens it and a `glyph-link` always does, `glyph-box` closes it,
 * and a `glyph-text` nested in a text context becomes the style carrier
 * `glyph-virtual-text` without changing the context. Placement is validated
 * when React enters an element (`getChildHostContext`), before any of its
 * children exist, so the first error is always the structural one.
 */
import type {ElementName} from '../dom/index.ts'

export type HostContext = {readonly isInsideText: boolean}

/** Host elements React may create; `glyph-root` is the container, never an element. */
export type HostElementName = Exclude<ElementName, 'glyph-root'>

const OUTSIDE_TEXT: HostContext = {isInsideText: false}
const INSIDE_TEXT: HostContext = {isInsideText: true}

export function rootHostContext(): HostContext {
  return OUTSIDE_TEXT
}

/** Host context React assigns to the children of an element of `type` placed in `parent`. */
export function childHostContext(parent: HostContext, type: string): HostContext {
  switch (type) {
    case 'glyph-box':
      if (parent.isInsideText) throw new Error("<Box> can't be nested inside <Text> component")
      return OUTSIDE_TEXT
    case 'glyph-text':
      // A nested <Text> is a virtual text carrier, not a new text root: it
      // keeps the surrounding context object, which is already inside text.
      return parent.isInsideText ? parent : INSIDE_TEXT
    case 'glyph-link':
      if (!parent.isInsideText) throw new Error('<Link> must be rendered inside <Text> component')
      return INSIDE_TEXT
    case 'glyph-root':
      throw rootElementError()
    default:
      throw unknownElementError(type)
  }
}

/**
 * The DOM element name for a React host type. `context` is the host context
 * React passes to `createInstance`, i.e. the one assigned by the parent, so a
 * `glyph-text` whose parent is a text element becomes `glyph-virtual-text`.
 * Placement was already validated when React entered the parent's children.
 */
export function resolveElementName(type: string, context: HostContext): HostElementName {
  switch (type) {
    case 'glyph-box':
      return 'glyph-box'
    case 'glyph-text':
      return context.isInsideText ? 'glyph-virtual-text' : 'glyph-text'
    case 'glyph-link':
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
