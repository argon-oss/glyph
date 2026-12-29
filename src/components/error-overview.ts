/**
 * `<ErrorOverview>`: the error screen the session shows when a component
 * throws.
 *
 * Invariant: renders the `GlyphError` code, message, full cause chain,
 * component stack and source excerpts, one element per painted row: the
 * overlay is a column Box whose children are all `Text` (or an excerpt Box of
 * `Text` rows), so no blank line is inserted between elements. Source files
 * are read through the optional `readSource` callback supplied by the session;
 * without it, when it has no source for the file, or when it throws, no
 * excerpt is rendered, never a fake one and never an overlay failure.
 *
 * Cause chain: follows `cause` links from the error to a leaf, printing one
 * `caused by <name>: <message>` line per link (non-Error causes print their
 * string form). `undefined` and `null` both mean no cause and print nothing.
 * A cycle in the chain ends the walk; a repeated object is not printed twice.
 */
import type {ReactElement} from 'react'
import {createElement} from 'react'
import {Box} from './box.ts'
import {Text} from './text.ts'
import type {GlyphError} from './glyph-error.ts'
import {assertKnownProps} from './props.ts'
import {parseStackFrames, type StackFrame} from './stack-frames.ts'
import {excerptFor, type SourceExcerpt, type SourceReader} from './source-excerpt.ts'

export type ErrorOverviewProps = {
  readonly error: GlyphError
  /** Read a source file for frame excerpts; absent means no excerpts; a throw means no excerpt for that file. */
  readonly readSource?: SourceReader
  /** Maximum stack frames rendered; a non-negative integer, defaults to 6. */
  readonly maxFrames?: number
}

/** Maximum number of stack frames rendered by default; a constant so the layout stays bounded. */
const MAX_FRAMES_DEFAULT = 6

const ERROR_OVERVIEW_PROP_NAMES: ReadonlySet<string> = new Set(['error', 'readSource', 'maxFrames'])

function causeOf(error: unknown): unknown {
  if (typeof error === 'object' && error !== null && 'cause' in error) return error.cause
  return undefined
}

/** Every cause link after `error`, outermost first, with null/undefined ends and cycles cut. */
function causeChain(error: unknown): unknown[] {
  const chain: unknown[] = []
  const seen = new Set<unknown>([error])
  let current = causeOf(error)
  while (current !== undefined && current !== null && !seen.has(current)) {
    seen.add(current)
    chain.push(current)
    current = causeOf(current)
  }
  return chain
}

function describeCause(cause: unknown): string {
  return cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause)
}

function renderExcerpt(excerpt: SourceExcerpt, key: string): ReactElement {
  const last = excerpt.lines[excerpt.lines.length - 1]
  const width = String(last === undefined ? excerpt.start : last.number).length
  const children = excerpt.lines.map((line) => {
    const gutter = String(line.number).padStart(width, ' ')
    const marker = `${gutter} │ ${line.text}`
    const textProps = line.highlighted ? {color: 'red' as const} : {dim: true}
    return createElement(Text, {key: `line-${line.number}`, ...textProps}, marker)
  })
  return createElement(Box, {key, flexDirection: 'column'}, ...children)
}

function renderFrame(frame: StackFrame, index: number, readSource: SourceReader | undefined): ReactElement[] {
  const location = frame.function === null ? frame.file : `${frame.function} (${frame.file})`
  const label = `at ${location}:${frame.line}:${frame.column}`
  const out: ReactElement[] = [createElement(Text, {key: `frame-${index}`, dim: true}, label)]
  const excerpt = excerptFor(readSource, frame.file, frame.line)
  if (excerpt !== null) out.push(renderExcerpt(excerpt, `excerpt-${index}`))
  return out
}

export function ErrorOverview(props: ErrorOverviewProps): ReactElement {
  assertKnownProps('ErrorOverview', ERROR_OVERVIEW_PROP_NAMES, props)
  const {error} = props
  const readSource = props.readSource
  const maxFrames = props.maxFrames ?? MAX_FRAMES_DEFAULT
  if (!Number.isInteger(maxFrames) || maxFrames < 0) {
    throw new RangeError(`glyph: <ErrorOverview> "maxFrames" must be a non-negative integer, got ${String(maxFrames)}`)
  }
  const frames = parseStackFrames(error.stack).slice(0, maxFrames)
  const componentStack = error.componentStack

  // Every direct child of the column Box is one row group: a Text or an
  // excerpt Box of Text rows. No Newline separators, so rows are not doubled.
  const parts: ReactElement[] = [
    createElement(Text, {key: 'title', color: 'red', bold: true}, `${error.name}: ${error.message}`),
    createElement(Text, {key: 'code', dim: true}, `code ${error.code}`),
  ]
  for (const [index, cause] of causeChain(error).entries()) {
    parts.push(createElement(Text, {key: `cause-${index}`, color: 'yellow'}, `caused by ${describeCause(cause)}`))
  }
  for (const [index, frame] of frames.entries()) {
    parts.push(...renderFrame(frame, index, readSource))
  }
  if (componentStack !== null && componentStack.trim() !== '') {
    parts.push(createElement(Text, {key: 'stack', dim: true}, 'component stack'))
    for (const [index, line] of componentStack.split('\n').entries()) {
      const trimmed = line.trim()
      if (trimmed === '') continue
      parts.push(createElement(Text, {key: `stack-line-${index}`, dim: true}, trimmed))
    }
  }
  return createElement(Box, {flexDirection: 'column'}, ...parts)
}
