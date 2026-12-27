/**
 * Reads a golden input file (`<name>.input.json`), draws its runs into a
 * Screen, diffs it against the previous frame and serializes the result.
 * Expected bytes live beside the input in `<name>.expected`; tests compare
 * literally.
 */

import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {defaultStyle, type Color, type TextStyle, type UnderlineStyle} from '../../src/termio/index.ts'
import type {Size} from '../../src/layout/index.ts'
import {createScreen, diff, setText, type Screen} from '../../src/screen/index.ts'
import {serializeFrame, type ClearReason, type Cursor, type Frame} from '../../src/frame/index.ts'

type RunInput = {
  readonly x: number
  readonly y: number
  readonly text: string
  readonly style: TextStyle
  readonly hyperlink: string | undefined
  readonly noSelect: boolean
}

type FrameInput = {
  readonly viewport: Size
  readonly cursor: Cursor
  readonly clear: ClearReason | null
  readonly runs: readonly RunInput[]
}

function readJson(name: string): unknown {
  const path = fileURLToPath(new URL(`./${name}.input.json`, import.meta.url))
  return JSON.parse(readFileSync(path, 'utf8')) as unknown
}

type Json = Record<string, unknown>

function record(value: unknown, label: string): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`golden input: ${label} must be an object`)
  }
  return value as Json
}

function numberAt(value: Json, key: string): number {
  const found = value[key]
  if (typeof found !== 'number' || !Number.isFinite(found)) {
    throw new Error(`golden input: ${key} must be a finite number`)
  }
  return found
}

function stringAt(value: Json, key: string): string {
  const found = value[key]
  if (typeof found !== 'string') throw new Error(`golden input: ${key} must be a string`)
  return found
}

function stringOrAbsent(value: Json, key: string): string | undefined {
  const found = value[key]
  if (found === undefined) return undefined
  if (typeof found !== 'string') throw new Error(`golden input: ${key} must be a string`)
  return found
}

function booleanOr(value: Json, key: string, fallback: boolean): boolean {
  const found = value[key]
  if (found === undefined) return fallback
  if (typeof found !== 'boolean') throw new Error(`golden input: ${key} must be a boolean`)
  return found
}

const NAMED_COLORS = [
  'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
  'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite',
] as const

function colorOf(value: unknown): Color {
  const color = record(value, 'color')
  const type = stringAt(color, 'type')
  switch (type) {
    case 'default':
      return {type: 'default'}
    case 'named': {
      const name = stringAt(color, 'name')
      const named = NAMED_COLORS.find((candidate) => candidate === name)
      if (named === undefined) throw new Error(`golden input: unknown named color ${name}`)
      return {type: 'named', name: named}
    }
    case 'indexed':
      return {type: 'indexed', index: numberAt(color, 'index')}
    case 'rgb':
      return {type: 'rgb', r: numberAt(color, 'r'), g: numberAt(color, 'g'), b: numberAt(color, 'b')}
    default:
      throw new Error(`golden input: unknown color type ${type}`)
  }
}

const UNDERLINES: readonly UnderlineStyle[] = ['none', 'single', 'double', 'curly', 'dotted', 'dashed']

function styleOf(value: unknown): TextStyle {
  if (value === undefined) return defaultStyle()
  const style = record(value, 'style')
  const underline = stringOrAbsent(style, 'underline') ?? 'none'
  const underlineStyle = UNDERLINES.find((candidate) => candidate === underline)
  if (underlineStyle === undefined) throw new Error(`golden input: unknown underline ${underline}`)
  const fg = style['fg'] === undefined ? defaultStyle().fg : colorOf(style['fg'])
  const bg = style['bg'] === undefined ? defaultStyle().bg : colorOf(style['bg'])
  return {
    fg,
    bg,
    bold: booleanOr(style, 'bold', false),
    dim: booleanOr(style, 'dim', false),
    italic: booleanOr(style, 'italic', false),
    underline: underlineStyle,
    blink: booleanOr(style, 'blink', false),
    inverse: booleanOr(style, 'inverse', false),
    hidden: booleanOr(style, 'hidden', false),
    strikethrough: booleanOr(style, 'strikethrough', false),
    overline: booleanOr(style, 'overline', false),
  }
}

function runsOf(value: unknown): RunInput[] {
  if (!Array.isArray(value)) throw new Error('golden input: runs must be an array')
  return value.map((entry) => {
    const run = record(entry, 'run')
    return {
      x: numberAt(run, 'x'),
      y: numberAt(run, 'y'),
      text: stringAt(run, 'text'),
      style: styleOf(run['style']),
      hyperlink: stringOrAbsent(run, 'hyperlink'),
      noSelect: booleanOr(run, 'noSelect', false),
    }
  })
}

function clearReasonOf(value: unknown): ClearReason | null {
  if (value === null || value === 'resize' || value === 'offscreen' || value === 'clear' || value === 'first-frame') {
    return value
  }
  throw new Error(`golden input: unknown clear reason ${JSON.stringify(value)}`)
}

function cursorOf(value: unknown): Cursor {
  const cursor = record(value, 'cursor')
  const visible = cursor['visible']
  if (typeof visible !== 'boolean') throw new Error('golden input: cursor.visible must be a boolean')
  return {x: numberAt(cursor, 'x'), y: numberAt(cursor, 'y'), visible}
}

/** Parse and validate a golden input file. */
export function readGoldenInput(name: string): FrameInput {
  const raw = record(readJson(name), name)
  const viewport = record(raw['viewport'], 'viewport')
  return {
    viewport: {width: numberAt(viewport, 'width'), height: numberAt(viewport, 'height')},
    cursor: cursorOf(raw['cursor']),
    clear: clearReasonOf(raw['clear']),
    runs: runsOf(raw['runs']),
  }
}

/** The runs of a `previousRuns` field, if the fixture defines one. */
export function readPreviousRuns(name: string): RunInput[] | undefined {
  const raw = record(readJson(name), name)
  return raw['previousRuns'] === undefined ? undefined : runsOf(raw['previousRuns'])
}

function draw(viewport: Size, runs: readonly RunInput[]): Screen {
  const screen = createScreen(viewport.width, viewport.height)
  for (const run of runs) {
    setText(screen, run.x, run.y, run.text, run.style, {
      ...(run.hyperlink !== undefined ? {hyperlink: run.hyperlink} : {}),
      ...(run.noSelect ? {noSelect: true} : {}),
    })
  }
  return screen
}

/** First frame: the runs drawn on an empty previous screen. */
export function renderFirstFrame(input: FrameInput): string {
  const screen = draw(input.viewport, input.runs)
  const frame: Frame = {screen, viewport: input.viewport, cursor: input.cursor, clear: input.clear}
  return serializeFrame(frame, diff(undefined, screen))
}

/** Second frame: the fixture's previous runs replaced by its runs. */
export function renderSecondFrame(input: FrameInput, previousRuns: readonly RunInput[]): string {
  const prevScreen = draw(input.viewport, previousRuns)
  const nextScreen = draw(input.viewport, input.runs)
  const frame: Frame = {screen: nextScreen, viewport: input.viewport, cursor: input.cursor, clear: input.clear}
  return serializeFrame(frame, diff(prevScreen, nextScreen))
}

/** Expected bytes of a golden fixture, verbatim. */
export function readExpected(name: string): string {
  return readFileSync(fileURLToPath(new URL(`./${name}.expected`, import.meta.url)), 'utf8')
}
