/**
 * Source excerpts for `ErrorOverview`.
 *
 * Invariant: the component layer may not read files (`node:` is confined to
 * session), so the source reader is injected. The pure helpers here compute
 * the excerpt window around a line from the reader's text; an absent or
 * undefined reader source yields no excerpt rather than an error.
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
export const EXCERPT_CONTEXT = 2

/**
 * Build an excerpt of `file` centered on `line`. Returns `null` when the
 * reader is absent, has no source for the file, or the line is out of range.
 */
export function excerptFor(
  readSource: SourceReader | undefined,
  file: string,
  line: number,
  context: number = EXCERPT_CONTEXT,
): SourceExcerpt | null {
  if (readSource === undefined || !Number.isInteger(line) || line < 1) return null
  const source = readSource(file)
  if (source === undefined) return null
  const all = source.split('\n')
  if (line > all.length) return null
  const start = Math.max(1, line - context)
  const end = Math.min(all.length, line + context)
  const lines: SourceLine[] = []
  for (let number = start; number <= end; number++) {
    lines.push({number, text: all[number - 1] ?? '', highlighted: number === line})
  }
  return {start, lines}
}
