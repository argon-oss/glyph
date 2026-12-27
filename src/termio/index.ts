/**
 * Public surface of the termio layer: bytes -> semantic actions.
 *
 * Everything outside this layer imports from this file only.
 */

export type {
  Action,
  BellAction,
  Color,
  CursorAction,
  CursorDirection,
  CursorStyle,
  EraseAction,
  EraseRegion,
  EraseTarget,
  LinkAction,
  ModeAction,
  NamedColor,
  ResetAction,
  ScrollAction,
  SgrAction,
  TabStatusAction,
  TextAction,
  TextStyle,
  TitleAction,
  UnderlineStyle,
  UnknownAction,
} from './types.ts'
export {colorsEqual, defaultStyle, stylesEqual} from './types.ts'
export {createParser, StreamingParser, type Parser} from './parser.ts'
