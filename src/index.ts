/**
 * The public API of glyph. Everything exported here is stable; anything not
 * exported is internal and may change without notice.
 */

export {createRoot, render, type Instance, type Options, type Root, type StderrStream, type StdinStream, type StdoutStream} from './session.ts'

export {
  AlternateScreen,
  AppContext,
  Box,
  Button,
  ErrorOverview,
  GlyphError,
  Link,
  Newline,
  ScrollBox,
  SelectionContext,
  Spacer,
  StdinContext,
  StdoutContext,
  TerminalContext,
  Text,
  TimingContext,
  excerptFor,
  parseStackFrames,
  type AlternateScreenProps,
  type AppContextValue,
  type BorderProps,
  type BoxProps,
  type ButtonProps,
  type ColorValue,
  type ErrorOverviewProps,
  type GlyphErrorInit,
  type InputHandlers,
  type LinkProps,
  type ScrollBoxProps,
  type SearchHighlight,
  type SelectionContextValue,
  type SourceExcerpt,
  type SourceLine,
  type SourceReader,
  type SpacerProps,
  type StackFrame,
  type StdinContextValue,
  type StdinHandle,
  type StdoutContextValue,
  type StdoutHandle,
  type TabStatus,
  type TerminalClaim,
  type TerminalContextValue,
  type TerminalFocus,
  type TextProps,
  type TextStyleProps,
  type TimingContextValue,
} from './components/index.ts'

export {
  useAnimationFrame,
  useApp,
  useBoxMetrics,
  useDeclaredCursor,
  useHasSelection,
  useInput,
  useInterval,
  useSearchHighlight,
  useSelection,
  useStdin,
  useTabStatus,
  useTerminalFocus,
  useTerminalTitle,
  useTerminalViewport,
  type AnimationFrameCallback,
  type BoxMetrics,
  type InputHandler,
  type InputKey,
  type UseInputOptions,
} from './hooks/index.ts'

export {
  ClickEvent,
  FocusEvent,
  InputPasteEvent,
  KeyboardEvent,
  WheelEvent,
  type EventPhase,
  type WheelDirection,
  type InputEvent,
  type KeyEvent,
  type KeyModifiers,
  type KeyName,
  type MouseEvent,
  type PasteEvent,
  type TerminalResponse,
} from './input/index.ts'

export type {NamedColor} from './termio/index.ts'
export type {Color} from './termio/index.ts'
export type {Size} from './layout/index.ts'
export type {Cursor, FrameDiagnostics, PhaseTimings} from './frame/index.ts'
