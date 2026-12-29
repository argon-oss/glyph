/**
 * Public surface of the components layer.
 *
 * Everything outside this layer imports from this file only.
 */

export {
  AppContext,
  SelectionContext,
  StdinContext,
  StdoutContext,
  TerminalContext,
  TimingContext,
  type AppContextValue,
  type SearchHighlight,
  type SelectionContextValue,
  type StdinContextValue,
  type StdinHandle,
  type StdoutContextValue,
  type StdoutHandle,
  type TabStatus,
  type TerminalContextValue,
  type TerminalFocus,
  type TimingContextValue,
} from './contexts.ts'
export {GlyphError, type GlyphErrorInit} from './glyph-error.ts'
export {parseStackFrames, type StackFrame} from './stack-frames.ts'
export {Box, type BoxProps} from './box.ts'
export {Text, type TextProps} from './text.ts'
export {Spacer, type SpacerProps} from './spacer.ts'
export {Newline} from './newline.ts'
export {Link, type LinkProps} from './link.ts'
export {Button, type ButtonProps} from './button.ts'
export type {BorderProps, ColorValue, InputHandlers, TextStyleProps} from './props.ts'
