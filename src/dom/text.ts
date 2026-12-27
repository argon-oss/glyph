/**
 * Flattening and measuring text subtrees.
 *
 * Invariant: a text subtree is rooted at `glyph-text`; only its `#text` leaves
 * contribute characters. Style merges parent -> child from `defaultStyle()`,
 * and `glyph-link` sets the hyperlink for its descendants.
 */
import {defaultStyle, type TextStyle} from '../termio/index.ts'
import {expandTabs, stringWidth, wrapText, type TextWrapMode} from '../text/index.ts'
import type {DOMElement, DOMNode, TextSegment, TextStyles} from './types.ts'

const TRUNCATE_MODES: readonly TextWrapMode[] = [
  'truncate',
  'truncate-end',
  'truncate-start',
  'truncate-middle',
]

function assertTextRoot(element: DOMElement): void {
  if (element.nodeName !== 'glyph-text') {
    throw new Error(`Expected a glyph-text element, got ${element.nodeName}`)
  }
}

function mergeTextStyle(inherited: TextStyle, overlay: TextStyles | undefined): TextStyle {
  if (overlay === undefined) return inherited
  const underline = overlay.underline === undefined
    ? inherited.underline
    : typeof overlay.underline === 'boolean'
      ? overlay.underline ? 'single' : 'none'
      : overlay.underline
  return {
    fg: overlay.color ?? inherited.fg,
    bg: overlay.backgroundColor ?? inherited.bg,
    bold: overlay.bold ?? inherited.bold,
    dim: overlay.dim ?? inherited.dim,
    italic: overlay.italic ?? inherited.italic,
    underline,
    blink: overlay.blink ?? inherited.blink,
    inverse: overlay.inverse ?? inherited.inverse,
    hidden: overlay.hidden ?? inherited.hidden,
    strikethrough: overlay.strikethrough ?? inherited.strikethrough,
    overline: overlay.overline ?? inherited.overline,
  }
}

function linkHref(element: DOMElement, inherited: string | undefined): string | undefined {
  if (element.nodeName !== 'glyph-link') return inherited
  const href = element.attributes.href
  return href !== undefined && href !== '' ? href : undefined
}

function collectSegments(
  node: DOMNode,
  style: TextStyle,
  hyperlink: string | undefined,
  out: TextSegment[],
): void {
  if (node.nodeName === '#text') {
    if (node.nodeValue !== '') out.push({text: node.nodeValue, style, hyperlink})
    return
  }
  const childStyle = mergeTextStyle(style, node.style.text)
  const childLink = linkHref(node, hyperlink)
  for (const child of node.children) {
    collectSegments(child, childStyle, childLink, out)
  }
}

export function textSegments(element: DOMElement): TextSegment[] {
  assertTextRoot(element)
  const out: TextSegment[] = []
  const style = mergeTextStyle(defaultStyle(), element.style.text)
  const hyperlink = linkHref(element, undefined)
  for (const child of element.children) {
    collectSegments(child, style, hyperlink, out)
  }
  return out
}

export function plainText(element: DOMElement): string {
  assertTextRoot(element)
  return textSegments(element).map((segment) => segment.text).join('')
}

function wrapMode(element: DOMElement): TextWrapMode {
  return element.style.textWrap ?? 'wrap'
}

/**
 * Fit the subtree's text into `width` content-box cells.
 * The empty string yields no lines; a trailing newline yields a trailing empty line.
 */
export function layoutText(element: DOMElement, width: number | undefined): string[] {
  const text = plainText(element)
  if (text === '') return []
  const expanded = expandTabs(text)
  if (width === undefined || width <= 0) return expanded.split('\n')
  const mode = wrapMode(element)
  const wrapped = wrapText(expanded, width, mode)
  return wrapped.split('\n')
}

/** Content-box natural size of a text subtree, ignoring height. */
export function measure(
  element: DOMElement,
  width: number | undefined,
  widthMode: 'undefined' | 'exactly' | 'at-most',
): {readonly width: number; readonly height: number} {
  const lines = layoutText(element, widthMode === 'undefined' ? undefined : width)
  let widest = 0
  for (const line of lines) {
    const lineWidth = stringWidth(line)
    if (lineWidth > widest) widest = lineWidth
  }
  return {width: widest, height: lines.length}
}

export function isTruncateMode(mode: TextWrapMode): boolean {
  return TRUNCATE_MODES.includes(mode)
}
