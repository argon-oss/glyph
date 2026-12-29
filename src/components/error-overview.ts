/**
 * `<ErrorOverview>`: the error screen the session shows when a component
 * throws.
 *
 * Invariant: renders the `GlyphError` code, message, cause chain, component
 * stack and source excerpts. Source files are read through the optional
 * `readSource` callback supplied by the session; without it no excerpts are
 * rendered, never a fake one.
 */
import type {ReactElement} from 'react'
import {createElement} from 'react'
import {Box} from './box.ts'
import {Text} from './text.ts'
import {Newline} from './newline.ts'
import type {GlyphError} from './glyph-error.ts'
import {parseStackFrames, type StackFrame} from './stack-frames.ts'
import {excerptFor, type SourceExcerpt, type SourceReader} from './source-excerpt.ts'

export type ErrorOverviewProps = {
  readonly error: GlyphError
  /** Read a source file for frame excerpts; absent means no excerpts. */
  readonly readSource?: SourceReader
  /** Maximum stack frames rendered; defaults to 6. */
  readonly maxFrames?: number
}

/** Maximum number of excerpt lines per frame; a constant so the layout stays bounded. */
const MAX_FRAMES_DEFAULT = 6

function causeOf(error: unknown): unknown {
  if (typeof error === 'object' && error !== null && 'cause' in error) return error.cause
  return undefined
}

function renderExcerpt(excerpt: SourceExcerpt, key: number): ReactElement {
  const width = String(excerpt.start + excerpt.lines.length - 1).length
  const children = excerpt.lines.flatMap((line, index) => {
    const gutter = String(line.number).padStart(width, ' ')
    const marker = `${gutter} │ ${line.text}`
    const textProps = line.highlighted ? {color: 'red' as const} : {dim: true}
    return index === 0
      ? [createElement(Text, {key: `line-${line.number}`, ...textProps}, marker)]
      : [createElement(Newline, {key: `nl-${line.number}`}), createElement(Text, {key: `line-${line.number}`, ...textProps}, marker)]
  })
  return createElement(Box, {key, flexDirection: 'column'}, ...children)
}

function renderFrame(frame: StackFrame, index: number, readSource: SourceReader | undefined): ReactElement[] {
  const location = frame.function === null ? frame.file : `${frame.function} (${frame.file})`
  const label = `at ${location}:${frame.line}:${frame.column}`
  const out: ReactElement[] = [
    createElement(Text, {key: `frame-${index}`, dim: true}, label),
  ]
  const excerpt = excerptFor(readSource, frame.file, frame.line)
  if (excerpt !== null) out.push(renderExcerpt(excerpt, index))
  return out
}

export function ErrorOverview(props: ErrorOverviewProps): ReactElement {
  const {error} = props
  const readSource = props.readSource
  const maxFrames = props.maxFrames ?? MAX_FRAMES_DEFAULT
  const frames = parseStackFrames(error.stack).slice(0, maxFrames)
  const cause = causeOf(error)
  const causeText = cause === undefined ? null : cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause)
  const componentStack = error.componentStack

  const parts: ReactElement[] = [
    createElement(Text, {key: 'title', color: 'red', bold: true}, `${error.name}: ${error.message}`),
    createElement(Newline, {key: 'title-nl'}),
    createElement(Text, {key: 'code', dim: true}, `code ${error.code}`),
  ]
  if (causeText !== null) {
    parts.push(createElement(Newline, {key: 'cause-nl'}))
    parts.push(createElement(Text, {key: 'cause', color: 'yellow'}, `caused by ${causeText}`))
  }
  for (const [index, frame] of frames.entries()) {
    parts.push(createElement(Newline, {key: `frame-nl-${index}`}))
    parts.push(...renderFrame(frame, index, readSource))
  }
  if (componentStack !== null && componentStack.trim() !== '') {
    parts.push(createElement(Newline, {key: 'stack-nl'}))
    parts.push(createElement(Text, {key: 'stack', dim: true}, 'component stack'))
    for (const [index, line] of componentStack.split('\n').entries()) {
      const trimmed = line.trim()
      if (trimmed === '') continue
      parts.push(createElement(Newline, {key: `stack-line-nl-${index}`}))
      parts.push(createElement(Text, {key: `stack-line-${index}`, dim: true}, trimmed))
    }
  }
  return createElement(Box, {flexDirection: 'column'}, ...parts)
}
