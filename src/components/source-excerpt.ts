/**
 * Source excerpts for `ErrorOverview`.
 *
 * Invariant: the component layer may not read files (`node:` is confined to
 * session), so the source reader is injected. The pure helpers here compute
 * the excerpt window around a line from the reader's text; an absent reader,
 * a reader that has no source for the file, or a reader that throws (an
 * unreadable file such as EACCES) yields no excerpt rather than an error:
 * the overlay is the last line of defense and must never fail while rendering
 * an error. Source text is split into lines on `\n` with a trailing `\r`
 * stripped, so CRLF files render without stray carriage returns.
 */

export type SourceReader = (file: string) => string | undefined

export type SourceLine = {
  readonly number: number
  readonly text: string
  readonly highlighted: boolean
}

export type SourceExcerpt = {
  /** First line number shown, 1-based. */
  readonly start: number
  readonly lines: readonly SourceLine[]
}

/** Lines of context shown above and below the highlighted line. */
const EXCERPT_CONTEXT = 2

function readText(readSource: SourceReader, file: string): string | undefined {
  try {
    return readSource(file)
  } catch {
    // A reader that throws means the file cannot be shown, which is the same
    // contract as a reader without source for the file: no excerpt.
    return undefined
  }
}

/**
 * Build an excerpt of `file` centered on `line`. Returns `null` when the
 * reader is absent, has no source for the file, throws, or the line is out of
 * range. `context` is the number of lines shown above and below the line and
 * must be a non-negative integer (default 2 lines above and below); any other
 * value is a RangeError. A reader
 * that throws yields no excerpt: the overlay must render the error even when
 * the source file is unreadable.
 */
export function excerptFor(
  readSource: SourceReader | undefined,
  file: string,
  line: number,
  context: number = EXCERPT_CONTEXT,
): SourceExcerpt | null {
  if (!Number.isInteger(context) || context < 0) {
    throw new RangeError(`excerptFor: context must be a non-negative integer, got ${String(context)}`)
  }
  if (readSource === undefined || !Number.isInteger(line) || line < 1) return null
  const source = readText(readSource, file)
  if (source === undefined) return null
  const all = source.split('\n').map((text) => (text.endsWith('\r') ? text.slice(0, -1) : text))
  if (line > all.length) return null
  const start = Math.max(1, line - context)
  const end = Math.min(all.length, line + context)
  const lines: SourceLine[] = []
  for (let number = start; number <= end; number++) {
    lines.push({number, text: all[number - 1] ?? '', highlighted: number === line})
  }
  return {start, lines}
}
