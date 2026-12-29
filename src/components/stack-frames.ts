/**
 * Stack string -> source frames, for `ErrorOverview`.
 *
 * Invariants:
 * - Total over strings: malformed lines are skipped, never thrown.
 * - Recognizes V8 (`at fn (file:line:col)`, `at file:line:col`) and
 *   SpiderMonkey/JSC (`fn@file:line:col`, `@file:line:col`) frames.
 * - A frame exists only with a positive integer line and column; lines
 *   without a location (`at <anonymous>`) are not frames.
 * - The first line of a stack is the error message (`Error: ...`), never a
 *   frame, even when the message contains `@` and a `:line:col` tail (for
 *   example `Failed to load user@example.com:2:3`). The message line is
 *   skipped when present; JSC stacks without a message start with a frame
 *   line and are still parsed from the first line.
 * - A JSC frame line has the form `name@location` where `name` is a function
 *   name: it contains no whitespace and no `:`; a message such as
 *   `Error: contact foo@bar:1:2` is not a frame even when it is not the first
 *   line.
 */
export type StackFrame = {
  readonly file: string
  readonly line: number
  readonly column: number
  readonly function: string | null
}

type Location = {
  readonly file: string
  readonly line: number
  readonly column: number
}

const LOCATION = /^(.+):(\d+):(\d+)$/
/** A JSC function name: a single token with no whitespace, colon or parentheses. */
const JSC_NAME = /^[^\s:()]*$/

function parseLocation(text: string): Location | null {
  const match = LOCATION.exec(text.trim())
  if (match === null) return null
  const file = match[1]
  const lineText = match[2]
  const columnText = match[3]
  if (file === undefined || lineText === undefined || columnText === undefined) return null
  const line = Number(lineText)
  const column = Number(columnText)
  if (!Number.isSafeInteger(line) || !Number.isSafeInteger(column) || line <= 0 || column <= 0) return null
  return {file, line, column}
}

function parseV8(content: string): StackFrame | null {
  if (!content.endsWith(')')) {
    const location = parseLocation(content)
    return location === null ? null : {...location, function: null}
  }
  const open = content.lastIndexOf(' (')
  if (open === -1) return null
  const name = content.slice(0, open).trim()
  const location = parseLocation(content.slice(open + 2, -1))
  if (location === null) return null
  return {...location, function: name === '' ? null : name}
}

function parseFrame(line: string): StackFrame | null {
  const trimmed = line.trim()
  if (trimmed === '') return null
  if (trimmed.startsWith('at ')) return parseV8(trimmed.slice(3).trim())
  const separator = trimmed.indexOf('@')
  if (separator === -1) return null
  const name = trimmed.slice(0, separator).trim()
  if (!JSC_NAME.test(name)) return null
  const location = parseLocation(trimmed.slice(separator + 1))
  if (location === null) return null
  return {...location, function: name === '' ? null : name}
}

/** True when `line` is the message line at the head of a stack, not a frame. */
function isMessageLine(line: string): boolean {
  const trimmed = line.trim()
  if (trimmed.startsWith('at ')) return false
  // A V8 message is `<ErrorName>: <message>` or `<ErrorName>`; a JSC frame
  // starts with `name@location`, so it has no colon before its `@`.
  const at = trimmed.indexOf('@')
  const beforeAt = at === -1 ? trimmed : trimmed.slice(0, at)
  return beforeAt.includes(':')
}

/** Parse every frame line of a stack string, in order; unparseable lines are dropped. */
export function parseStackFrames(stack: string | null | undefined): StackFrame[] {
  if (stack === null || stack === undefined || stack === '') return []
  const frames: StackFrame[] = []
  for (const [index, line] of stack.split('\n').entries()) {
    if (index === 0 && isMessageLine(line)) continue
    const frame = parseFrame(line)
    if (frame !== null) frames.push(frame)
  }
  return frames
}
