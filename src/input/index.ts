/**
 * Public surface of the input layer: bytes -> normalized input events.
 *
 * Everything outside this layer imports from this file only.
 */

export type {
  InputEvent,
  InputParser,
  KeyEvent,
  KeyModifiers,
  KeyName,
  MouseEvent,
  PasteEvent,
  TerminalResponse,
} from './types.ts'
export {createInputParser} from './parser.ts'
