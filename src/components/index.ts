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
  type TerminalClaim,
  type TerminalContextValue,
  type TerminalFocus,
  type TimingContextValue,
  type BoxMetrics,
} from './contexts.ts'
export {GlyphError, type GlyphErrorInit} from './glyph-error.ts'
export {parseStackFrames, type StackFrame} from './stack-frames.ts'
export {Box, type BoxProps} from './box.ts'
export {Text, type TextProps} from './text.ts'
export {Spacer, type SpacerProps} from './spacer.ts'
export {Newline} from './newline.ts'
export {Link, type LinkProps} from './link.ts'
export {Button, type ButtonProps} from './button.ts'
export {ScrollBox, type ScrollBoxProps} from './scroll-box.ts'
export {AlternateScreen, type AlternateScreenProps} from './alternate-screen.ts'
export {ErrorOverview, type ErrorOverviewProps} from './error-overview.ts'
export {excerptFor, type SourceExcerpt, type SourceLine, type SourceReader} from './source-excerpt.ts'
export {
  useAppContext,
  useRequired,
  useSelectionContext,
  useStdinContext,
  useTerminalContext,
  useTimingContext,
} from './require-context.ts'
export {useTerminalClaim} from './use-terminal-claim.ts'
export {createTerminalSlot, type TerminalSlot} from './terminal-state.ts'
export type {BorderProps, ColorValue, InputHandlers, TextStyleProps} from './props.ts'
