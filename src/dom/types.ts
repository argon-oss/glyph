/**
 * Public types of the DOM layer.
 *
 * Invariant: every element owns at most one `LayoutNode` (null for text-style
 * carriers), and a node has at most one parent. Tree structure is enforced by
 * the mutation functions in `tree.ts`; style and attribute values are plain
 * data compared by value in `equality.ts`.
 */
import type {Color, TextStyle, UnderlineStyle} from '../termio/index.ts'
import type {TextWrapMode} from '../text/index.ts'
import type {LayoutNode, LayoutStyle} from '../layout/index.ts'

export type ElementName =
  | 'glyph-root'
  | 'glyph-box'
  | 'glyph-text'
  | 'glyph-virtual-text'
  | 'glyph-link'

export type NodeName = ElementName | '#text'

export type TextNode = {
  readonly nodeName: '#text'
  nodeValue: string
  readonly parent: DOMElement | null
}

export type DOMElement = {
  readonly nodeName: ElementName
  readonly children: readonly DOMNode[]
  readonly parent: DOMElement | null
  /** Layout node for root/box/text; null for virtual-text and link (they are text-style carriers). */
  readonly layout: LayoutNode | null
  readonly style: ElementStyle
  readonly attributes: ElementAttributes
  /** True when this node or a descendant changed since the last clearDirty. */
  dirty: boolean
}

export type DOMNode = DOMElement | TextNode

export type BorderStyle =
  | 'single'
  | 'double'
  | 'round'
  | 'bold'
  | 'singleDouble'
  | 'doubleSingle'
  | 'classic'
  | 'arrow'
  | 'dashed'

export type BorderSide = 'top' | 'right' | 'bottom' | 'left'

export type TextStyles = {
  readonly color?: Color
  readonly backgroundColor?: Color
  readonly bold?: boolean
  readonly dim?: boolean
  readonly italic?: boolean
  /** true = 'single', false = 'none'. */
  readonly underline?: UnderlineStyle | boolean
  readonly blink?: boolean
  readonly inverse?: boolean
  readonly hidden?: boolean
  readonly strikethrough?: boolean
  readonly overline?: boolean
}

export type BorderText = {
  readonly text: string
  readonly position?: 'top' | 'bottom'
  readonly align?: 'start' | 'center' | 'end'
  readonly offset?: number
  readonly color?: Color
  readonly dim?: boolean
}

export type ElementStyle = {
  readonly layout?: LayoutStyle
  readonly textWrap?: TextWrapMode
  readonly border?: BorderStyle
  readonly borderSides?: Partial<Record<BorderSide, boolean>>
  readonly borderText?: BorderText
  readonly borderColor?: Color
  readonly borderColors?: Partial<Record<BorderSide, Color>>
  readonly borderDim?: boolean
  readonly text?: TextStyles
  readonly backgroundColor?: Color
  readonly opaque?: boolean
  readonly noSelect?: boolean | 'from-left-edge'
}

export type ElementAttributes = {
  readonly href?: string
  readonly tabIndex?: number
  readonly autoFocus?: boolean
}

export type AttributeName = keyof ElementAttributes

/** Resolved text run for rendering: complete TextStyle (termio) + hyperlink. */
export type TextSegment = {
  readonly text: string
  readonly style: TextStyle
  readonly hyperlink: string | undefined
}
