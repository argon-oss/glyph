/**
 * Stack string -> source frames, for `ErrorOverview`.
 *
 * Invariants:
 * - Total over strings: malformed lines are skipped, never thrown.
 * - Recognizes V8 (`at fn (file:line:col)`, `at file:line:col`) and
 *   SpiderMonkey/JSC (`fn@file:line:col`, `@file:line:col`) frames.
 * - A frame exists only with a positive integer line and column; lines
 *   without a location (`at <anonymous>`) are not frames.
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
  const location = parseLocation(trimmed.slice(separator + 1))
  if (location === null) return null
  return {...location, function: name === '' ? null : name}
}

/** Parse every frame line of a stack string, in order; unparseable lines are dropped. */
export function parseStackFrames(stack: string | null | undefined): StackFrame[] {
  if (stack === null || stack === undefined || stack === '') return []
  const frames: StackFrame[] = []
  for (const line of stack.split('\n')) {
    const frame = parseFrame(line)
    if (frame !== null) frames.push(frame)
  }
  return frames
}
