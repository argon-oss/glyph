/**
 * The session: the single stateful boundary of glyph.
 *
 * Invariants:
 * - A session owns every external resource it touches: the stdin `data`
 *   listener, the stdout `resize` listener, the reference-counted raw mode,
 *   every timer requested through `TimingContext`, the pending-input
 *   disambiguation timer, and the patched console methods. `dispose` removes
 *   or restores all of them on every path, and is idempotent.
 * - Frames are produced only after a commit or a terminal-state change. A
 *   plan with no patches emits no bytes and reports no `onFrame`; every
 *   emitted frame writes exactly the serialized plan and then reports its
 *   `FrameDiagnostics`.
 * - Terminal-state slots (title, declared cursor, tab status, search
 *   highlight, alternate screen) publish through `createTerminalSlot`; one
 *   shared rank counter orders every slot, so tree position decides the
 *   visible owner across all of them.
 * - An uncaught component error is wrapped in a `GlyphError` and replaced by
 *   an `ErrorOverview`; the session stays mounted with its listeners until it
 *   is unmounted or exits. A failure while rendering the overlay is written
 *   to stderr instead of recursing.
 * - `waitUntilExit` resolves exactly once, when the session is disposed;
 *   an error passed to `exit` is written to stderr, never swallowed and
 *   never turned into an unhandled rejection.
 */

import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {format} from 'node:util'
import {createElement, useMemo, useSyncExternalStore} from 'react'
import type {ReactElement, ReactNode} from 'react'
import {
  AppContext,
  ErrorOverview,
  GlyphError,
  SelectionContext,
  StdinContext,
  StdoutContext,
  TerminalContext,
  TimingContext,
  createTerminalSlot,
  type AppContextValue,
  type SearchHighlight,
  type SelectionContextValue,
  type StdinContextValue,
  type StdinHandle,
  type StdoutContextValue,
  type StdoutHandle,
  type TabStatus,
  type TerminalClaim,
  type TerminalContextValue,
  type TerminalFocus,
  type TimingContextValue,
  type BoxMetrics,
} from './components/index.ts'
import type {DOMElement} from './dom/index.ts'
import {createRenderer} from './renderer/index.ts'
import {
  frameDiagnostics,
  paint,
  planFrame,
  serializeFrame,
  type Cursor,
  type Frame,
  type FrameDiagnostics,
} from './frame/index.ts'
import {
  clearSelection,
  createDispatcher,
  createInputParser,
  getSelectedText,
  hasSelection,
  type InputDispatcher,
  type InputEvent,
  type TerminalResponse,
} from './input/index.ts'
import type {Rectangle, Size} from './layout/index.ts'
import {getCell, type Screen} from './screen/index.ts'
import {defaultStyle, stylesEqual, type Color, type NamedColor} from './termio/index.ts'

const ESC = '\u001B'
const OSC = '\u001B]'
const ST = '\u001B\\'
const ENTER_ALT_SCREEN = `${ESC}[?1049h`
const EXIT_ALT_SCREEN = `${ESC}[?1049l`
const SHOW_CURSOR = `${ESC}[?25h`
const FRAME_INTERVAL_MS = 16
// Conventional xterm-style delay for telling a lone Escape from the start of
// a split escape sequence: long enough for the rest of the sequence to arrive
// in the next chunk, short enough that a lone Escape still answers promptly.
const ESCAPE_TIMEOUT_MS = 50
const RENDER_ERROR_CODE = 'GLYPH_RENDER_ERROR'
const HIDDEN_CURSOR: Cursor = {x: 0, y: 0, visible: false}
const ZERO_METRICS: BoxMetrics = {width: 0, height: 0, left: 0, top: 0}
const DEFAULT_COLUMNS = 80
const DEFAULT_ROWS = 24
const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug'] as const

/** Structural stdin handle accepted by `Options`; `process.stdin` satisfies it. */
export type StdinStream = {
  readonly isTTY?: boolean | undefined
  on(event: 'data', listener: (chunk: string | Uint8Array) => void): unknown
  off(event: 'data', listener: (chunk: string | Uint8Array) => void): unknown
  resume?(): unknown
  pause?(): unknown
  setRawMode?(enabled: boolean): unknown
}

/** Structural stdout handle accepted by `Options`; `process.stdout` satisfies it. */
export type StdoutStream = {
  readonly isTTY?: boolean | undefined
  readonly columns?: number | undefined
  readonly rows?: number | undefined
  write(data: string): boolean
  on(event: 'resize', listener: () => void): unknown
  off(event: 'resize', listener: () => void): unknown
}

/** Structural stderr handle accepted by `Options`. */
export type StderrStream = {
  write(data: string): boolean
}

export type Options = {
  readonly stdout?: StdoutStream
  readonly stdin?: StdinStream
  readonly stderr?: StderrStream
  /** When true (default), Ctrl+C input exits the app before dispatch. */
  readonly exitOnCtrlC?: boolean
  /** When true, console methods write through the session and force a full repaint; default false. */
  readonly patchConsole?: boolean
  /** Called with the diagnostics of every emitted frame. */
  readonly onFrame?: (diagnostics: FrameDiagnostics) => void
}

export type Instance = {
  rerender(element: ReactNode): void
  unmount(): void
  waitUntilExit(): Promise<void>
}

export type Root = {
  render(element: ReactNode): void
  unmount(): void
  waitUntilExit(): Promise<void>
}

type Store<T> = {
  get(): T
  /** Returns true when the value changed. */
  set(next: T): boolean
  subscribe(listener: () => void): () => void
}

function createStore<T>(initial: T): Store<T> {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(next) {
      if (Object.is(value, next)) return false
      value = next
      for (const listener of [...listeners]) listener()
      return true
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

type SelectionSnapshot = {readonly text: string; readonly hasSelection: boolean}

type Session = {
  readonly rawModeSupported: boolean
  readonly stdinHandle: StdinHandle
  readonly stdoutHandle: StdoutHandle
  readonly rawModeEnabled: Store<boolean>
  readonly viewport: Store<Size>
  readonly focus: Store<TerminalFocus>
  readonly selection: Store<SelectionSnapshot>
  readonly title: Store<string | null>
  readonly cursor: Store<Cursor | null>
  readonly tabStatus: Store<TabStatus | null>
  readonly search: Store<SearchHighlight | null>
  readonly alternateScreen: Store<boolean>
  readonly setRawMode: (enabled: boolean) => void
  readonly subscribeInput: (listener: (event: InputEvent) => void) => () => void
  readonly writeStdout: (data: string) => void
  readonly exitApp: (error?: Error) => void
  readonly clearSelection: () => void
  readonly subscribeFocus: (listener: (focus: TerminalFocus) => void) => () => void
  readonly nextOrder: () => number
  readonly claimTitle: (title: string | null, order: number) => TerminalClaim<string | null>
  readonly claimCursor: (cursor: Cursor | null, order: number) => TerminalClaim<Cursor | null>
  readonly claimTabStatus: (status: TabStatus | null, order: number) => TerminalClaim<TabStatus | null>
  readonly claimSearchHighlight: (query: string | null, order: number) => TerminalClaim<string | null>
  readonly claimAlternateScreen: (active: boolean, order: number) => TerminalClaim<boolean>
  readonly subscribeMetrics: (listener: () => void) => () => void
  readonly getMetrics: (element: DOMElement | null) => BoxMetrics
  readonly timing: TimingContextValue
  render(element: ReactNode): void
  unmount(): void
  readonly exited: Promise<void>
}

function now(): number {
  return performance.now()
}

function readViewport(stdout: StdoutStream): Size {
  const columns = stdout.columns
  const rows = stdout.rows
  return {
    width: typeof columns === 'number' && Number.isInteger(columns) && columns > 0 ? columns : DEFAULT_COLUMNS,
    height: typeof rows === 'number' && Number.isInteger(rows) && rows > 0 ? rows : DEFAULT_ROWS,
  }
}

function validateDelay(callee: string, delayMs: number): void {
  if (!Number.isFinite(delayMs) || delayMs < 0) {
    throw new RangeError(`glyph: ${callee} delay must be a finite non-negative number, got ${String(delayMs)}`)
  }
}

const NAMED_HEX: Readonly<Record<NamedColor, string>> = {
  black: '#000000',
  red: '#cd0000',
  green: '#00cd00',
  yellow: '#cdcd00',
  blue: '#0000ee',
  magenta: '#cd00cd',
  cyan: '#00cdcd',
  white: '#e5e5e5',
  brightBlack: '#7f7f7f',
  brightRed: '#ff0000',
  brightGreen: '#00ff00',
  brightYellow: '#ffff00',
  brightBlue: '#5c5cff',
  brightMagenta: '#ff00ff',
  brightCyan: '#00ffff',
  brightWhite: '#ffffff',
}

const NAMED_ORDER: readonly NamedColor[] = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
]

const CUBE_LEVELS: readonly number[] = [0, 95, 135, 175, 215, 255]

function hexByte(value: number): string {
  return value.toString(16).padStart(2, '0')
}

function indexedHex(index: number): string {
  if (index < 16) {
    const name = NAMED_ORDER[index]
    return name === undefined ? '#000000' : NAMED_HEX[name]
  }
  if (index < 232) {
    const value = index - 16
    const r = CUBE_LEVELS[Math.floor(value / 36)] ?? 0
    const g = CUBE_LEVELS[Math.floor((value % 36) / 6)] ?? 0
    const b = CUBE_LEVELS[value % 6] ?? 0
    return `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`
  }
  const gray = 8 + (index - 232) * 10
  return `#${hexByte(gray)}${hexByte(gray)}${hexByte(gray)}`
}

/** `#rrggbb` form of a color; `null` for the terminal default. */
function colorHex(color: Color): string | null {
  switch (color.type) {
    case 'default':
      return null
    case 'named':
      return NAMED_HEX[color.name]
    case 'indexed':
      return indexedHex(color.index)
    case 'rgb':
      return `#${hexByte(color.r)}${hexByte(color.g)}${hexByte(color.b)}`
  }
}

/** Strip C0 controls and DEL so app text cannot inject terminal sequences. */
function sanitizeText(text: string): string {
  let out = ''
  for (const char of text) {
    const code = char.codePointAt(0)
    if (code === undefined || code < 0x20 || code === 0x7f) continue
    out += char
  }
  return out
}

function escapeTabValue(value: string): string {
  return sanitizeText(value).replace(/\\/g, '\\\\').replace(/;/g, '\\;')
}

function encodeTitle(title: string | null): string {
  return `${OSC}2;${title === null ? '' : sanitizeText(title)}${ST}`
}

function encodeTabStatus(status: TabStatus | null): string {
  const fields: string[] = []
  if (status === null) {
    fields.push('indicator=', 'status=', 'status-color=')
  } else {
    if (status.indicator !== undefined) {
      fields.push(`indicator=${status.indicator === null ? '' : (colorHex(status.indicator) ?? '')}`)
    }
    if (status.status !== undefined) {
      fields.push(`status=${status.status === null ? '' : escapeTabValue(status.status)}`)
    }
    if (status.statusColor !== undefined) {
      fields.push(`status-color=${status.statusColor === null ? '' : (colorHex(status.statusColor) ?? '')}`)
    }
  }
  if (fields.length === 0) return ''
  return `${OSC}21337;${fields.join(';')}${ST}`
}

function screenText(screen: Screen): string {
  const rows: string[] = []
  for (let y = 0; y < screen.height; y++) {
    let row = ''
    for (let x = 0; x < screen.width; x++) {
      const cell = getCell(screen, x, y)
      if (cell === undefined || cell.width === 0) continue
      row += cell.text
    }
    rows.push(row.replace(/\s+$/, ''))
  }
  return rows.join('\n')
}

function countMatches(screen: Screen | undefined, query: string): number {
  if (screen === undefined || query === '') return 0
  const text = screenText(screen)
  let count = 0
  let from = 0
  for (;;) {
    const index = text.indexOf(query, from)
    if (index < 0) return count
    count += 1
    from = index + query.length
  }
}

function isCtrlC(event: InputEvent): boolean {
  return (
    event.type === 'key' &&
    event.name === null &&
    event.text === 'c' &&
    event.modifiers.ctrl &&
    event.eventType !== 3
  )
}

function autoFocusCandidate(node: DOMElement, alreadyFocused: WeakSet<DOMElement>): DOMElement | null {
  if (node.attributes.autoFocus === true && !alreadyFocused.has(node)) return node
  for (const child of node.children) {
    if (child.nodeName === '#text') continue
    const found = autoFocusCandidate(child, alreadyFocused)
    if (found !== null) return found
  }
  return null
}

function toGlyphError(error: unknown, componentStack: string | null | undefined): GlyphError {
  const message = error instanceof Error ? error.message : String(error)
  const glyphError = new GlyphError({
    code: RENDER_ERROR_CODE,
    message,
    cause: error,
    componentStack: componentStack ?? null,
  })
  if (error instanceof Error && typeof error.stack === 'string') glyphError.stack = error.stack
  return glyphError
}

function formatError(error: unknown): string {
  const text = error instanceof Error ? (error.stack ?? error.message) : String(error)
  return `${text}\n`
}

function readSourceFile(file: string): string | undefined {
  let path = file
  if (path.startsWith('file://')) {
    try {
      path = fileURLToPath(path)
    } catch {
      // A malformed file URL names no readable source; the overlay omits the excerpt.
      return undefined
    }
  }
  try {
    return readFileSync(resolve(path), 'utf8')
  } catch {
    // An unreadable file names no source to show; the overlay renders without the excerpt.
    return undefined
  }
}

function createSession(options: Options): Session {
  const stdout = options.stdout ?? process.stdout
  const stdin = options.stdin ?? process.stdin
  const stderr = options.stderr ?? process.stderr
  const exitOnCtrlC = options.exitOnCtrlC ?? true
  const patchConsole = options.patchConsole ?? false
  const onFrame = options.onFrame

  const rawSetRawMode = stdin.isTTY === true && typeof stdin.setRawMode === 'function' ? stdin.setRawMode.bind(stdin) : null
  const rawModeSupported = rawSetRawMode !== null

  const rawModeEnabled = createStore(false)
  const viewport = createStore<Size>(readViewport(stdout))
  const focus = createStore<TerminalFocus>('focused')
  const selection = createStore<SelectionSnapshot>({text: '', hasSelection: false})
  const title = createStore<string | null>(null)
  const cursor = createStore<Cursor | null>(null)
  const tabStatus = createStore<TabStatus | null>(null)
  const search = createStore<SearchHighlight | null>(null)
  const alternateScreen = createStore(false)

  const inputListeners = new Set<(event: InputEvent) => void>()
  const metricsListeners = new Set<() => void>()
  let metricsCache = new Map<DOMElement, BoxMetrics>()
  let paintedRects: ReadonlyMap<DOMElement, Rectangle> = new Map()
  const timeouts = new Map<number, ReturnType<typeof setTimeout>>()
  const intervals = new Map<number, ReturnType<typeof setInterval>>()
  const frames = new Map<number, ReturnType<typeof setTimeout>>()
  const autoFocused = new WeakSet<DOMElement>()
  const parser = createInputParser()
  let nextHandle = 1

  let started = false
  let disposed = false
  let exitRequested = false
  let pendingExit: {readonly error: Error | undefined} | null = null
  let rawHolders = 0
  let driveDepth = 0
  let inputDepth = 0
  let settling = false
  let pendingSync = false
  let pendingPaint = false
  let pendingAutoFocus = false
  let settleScheduled = false
  let handlingError = false
  let alternateActive = false
  let previousFrame: Frame | undefined
  let lastScreen: Screen | undefined
  let restoreConsole: (() => void) | null = null
  // The one pending-input disambiguation timer; a separate handle from every
  // TimingContext handle so it never disturbs their numbering.
  let escapeTimer: ReturnType<typeof setTimeout> | null = null

  let resolveExit: () => void = () => undefined
  const exited = new Promise<void>((resolve) => {
    resolveExit = resolve
  })

  const stdinHandle: StdinHandle = stdin.isTTY === true ? {isTTY: true} : {}
  const stdoutHandle: StdoutHandle = stdout.isTTY === true ? {isTTY: true} : {}

  function writeRaw(data: string): void {
    if (data === '') return
    stdout.write(data)
  }

  /**
   * Writing through the stdout context is outside the frame loop, so the
   * terminal content is unknown until the next frame: invalidate the diff
   * base and the next frame is a full repaint.
   */
  function writeStdout(data: string): void {
    stdout.write(data)
    previousFrame = undefined
  }

  function writeError(error: unknown): void {
    stderr.write(formatError(error))
  }

  /** Report a failure on stderr; stderr is the last channel, so a failure there has nowhere to go. */
  function reportQuietly(error: unknown): void {
    try {
      writeError(error)
    } catch {
      return
    }
  }

  /** Run one best-effort step; its failure goes to stderr and never stops the next step. */
  function tryStep(step: () => void): void {
    try {
      step()
    } catch (error) {
      reportQuietly(error)
    }
  }

  function requestSync(): void {
    pendingSync = true
    if (driveDepth === 0 && inputDepth === 0 && !disposed) settleDriven()
  }

  function publish<T>(store: Store<T>, value: T): void {
    if (store.set(value)) requestSync()
  }

  // -- Terminal-state slots ---------------------------------------------------

  const titleSlot = createTerminalSlot<string | null>(null, (value) => {
    title.set(value)
    if (started && !disposed) writeRaw(encodeTitle(value))
    requestSync()
  })
  const cursorSlot = createTerminalSlot<Cursor | null>(null, (value) => {
    publish(cursor, value)
    requestFrame()
  })
  const tabStatusSlot = createTerminalSlot<TabStatus | null>(null, (value) => {
    tabStatus.set(value)
    if (started && !disposed) writeRaw(encodeTabStatus(value))
    requestSync()
  })
  const searchSlot = createTerminalSlot<string | null>(null, (query) => {
    search.set(query === null ? null : {query, matchCount: countMatches(lastScreen, query)})
    requestSync()
  })
  const alternateSlot = createTerminalSlot<boolean>(false, (active) => {
    alternateScreen.set(active)
    if (active !== alternateActive) {
      alternateActive = active
      if (started && !disposed) writeRaw(active ? ENTER_ALT_SCREEN : EXIT_ALT_SCREEN)
      previousFrame = undefined
    }
    // The transition bytes and the invalidated diff base are in place before
    // the settle loop can paint, so no frame lands on the old screen.
    pendingPaint = true
    requestSync()
  })

  function nextOrder(): number {
    return titleSlot.nextOrder()
  }

  // -- Frame loop -------------------------------------------------------------

  const rendererState = {
    root: createRenderer({
      onCommit: () => {
        if (disposed || !started) return
        pendingPaint = true
        pendingAutoFocus = true
        if (!settling && driveDepth === 0 && inputDepth === 0) {
          // A commit driven by React's own scheduler (an async state update)
          // has not run its passive effects yet; painting in the commit would
          // miss claims made by effects and paint a stale frame first, so the
          // settle runs in a microtask that flushes the effects before paint.
          if (settleScheduled) return
          settleScheduled = true
          queueMicrotask(() => {
            settleScheduled = false
            if (disposed || settling) return
            drive(() => {
              rendererState.root.flushSync()
            })
          })
        }
      },
      onUncaughtError: (error: unknown, info: {componentStack?: string | null}) => {
        if (disposed || handlingError) {
          reportQuietly(error)
          return
        }
        handlingError = true
        try {
          pendingAutoFocus = false
          const glyphError = toGlyphError(error, info.componentStack)
          rendererState.root.render(wrap(createElement(ErrorOverview, {error: glyphError, readSource: readSourceFile})))
        } catch (overlayError) {
          // Rendering the overlay itself failed: the original error was
          // already reported through the re-entered callback (handlingError),
          // so this failure is reported and the session stays alive.
          reportQuietly(overlayError)
        } finally {
          handlingError = false
        }
      },
    }),
  }

  function rootElement(): DOMElement {
    return rendererState.root.element
  }

  const dispatcher: InputDispatcher = createDispatcher(rootElement(), {
    cellIsBlank: (col, row) => {
      if (lastScreen === undefined) return true
      const cell = getCell(lastScreen, col, row)
      if (cell === undefined) return true
      return cell.text === ' ' && cell.width === 1 && cell.hyperlink === undefined && stylesEqual(cell.style, defaultStyle())
    },
  })

  function publishSelectionState(): void {
    const text = lastScreen === undefined ? '' : getSelectedText(dispatcher.selection, lastScreen)
    const selected = hasSelection(dispatcher.selection)
    const current = selection.get()
    if (current.text === text && current.hasSelection === selected) return
    selection.set({text, hasSelection: selected})
    requestSync()
  }

  function refreshSearchMatch(): void {
    const query = searchSlot.get()
    if (query === null) return
    const matchCount = countMatches(lastScreen, query)
    const current = search.get()
    if (current !== null && current.query === query && current.matchCount === matchCount) return
    search.set({query, matchCount})
    requestSync()
  }

  function getMetrics(element: DOMElement | null): BoxMetrics {
    if (element === null) return ZERO_METRICS
    return metricsCache.get(element) ?? ZERO_METRICS
  }

  /**
   * Republish painted metrics after a paint: an element whose rect is
   * unchanged keeps its cached metrics object, listeners are notified only
   * when some element's metrics actually changed, and a changed publish
   * requests a sync flush like selection state does.
   */
  function publishMetrics(rects: ReadonlyMap<DOMElement, Rectangle>): void {
    let changed = metricsCache.size !== rects.size
    const next = new Map<DOMElement, BoxMetrics>()
    for (const [element, rect] of rects) {
      const previous = metricsCache.get(element)
      if (
        previous !== undefined &&
        previous.width === rect.width &&
        previous.height === rect.height &&
        previous.left === rect.x &&
        previous.top === rect.y
      ) {
        next.set(element, previous)
      } else {
        next.set(element, {width: rect.width, height: rect.height, left: rect.x, top: rect.y})
        changed = true
      }
    }
    metricsCache = next
    if (!changed) return
    for (const listener of [...metricsListeners]) listener()
    requestSync()
  }

  function refreshDerived(): void {
    publishSelectionState()
    refreshSearchMatch()
    publishMetrics(paintedRects)
  }

  function paintOnce(): void {
    const viewportSize = viewport.get()
    const declared = cursorSlot.get() ?? HIDDEN_CURSOR
    const start = now()
    const painted = paint(rendererState.root.element, viewportSize, declared)
    const afterPaint = now()
    const planned = planFrame(previousFrame, {screen: painted.screen, viewport: viewportSize, cursor: painted.cursor})
    const afterPlan = now()
    lastScreen = painted.screen
    paintedRects = painted.rects
    dispatcher.setRects(painted.rects)
    if (planned.patches.length === 0) {
      refreshDerived()
      return
    }
    const bytes = serializeFrame(planned.frame, planned.patches)
    const afterSerialize = now()
    let afterWrite = afterSerialize
    if (bytes.length > 0) {
      try {
        stdout.write(bytes)
      } catch (error) {
        // The terminal is in an unknown state after a failed write, so the
        // diff base is dropped and the next frame repaints fully.
        previousFrame = undefined
        refreshDerived()
        reportQuietly(error)
        return
      }
      afterWrite = now()
    }
    previousFrame = planned.frame
    refreshDerived()
    const diagnostics = frameDiagnostics({
      timings: {
        layout: 0,
        render: afterPaint - start,
        diff: afterPlan - afterPaint,
        serialize: afterSerialize - afterPlan,
        write: afterWrite - afterSerialize,
      },
      patches: planned.patches,
    })
    if (onFrame !== undefined) {
      // The frame is already written; a user callback failure is reported
      // and never escapes the settle loop or corrupts the session state.
      try {
        onFrame(diagnostics)
      } catch (error) {
        reportQuietly(error)
      }
    }
  }

  function paintFrame(): void {
    if (!started || disposed) return
    paintOnce()
  }

  function requestFrame(): void {
    pendingPaint = true
    if (!settling && driveDepth === 0 && inputDepth === 0 && !disposed) settleDriven()
  }

  // -- React wiring -----------------------------------------------------------

  function wrap(node: ReactNode): ReactElement {
    return createElement(SessionProvider, {session}, node)
  }

  // -- Exit, disposal and auto-focus ------------------------------------------

  function finalizeExit(): void {
    const pending = pendingExit
    pendingExit = null
    if (pending === null) return
    try {
      if (pending.error !== undefined) writeError(pending.error)
    } catch (error) {
      reportQuietly(error)
    } finally {
      dispose()
    }
  }

  function settleDriven(): void {
    if (settling) return
    settling = true
    try {
      while (!disposed) {
        if (pendingExit !== null && inputDepth === 0) {
          finalizeExit()
          return
        }
        if (pendingAutoFocus && driveDepth === 0 && inputDepth === 0) {
          pendingAutoFocus = false
          if (started && dispatcher.focus.activeElement() === null) {
            const candidate = autoFocusCandidate(rendererState.root.element, autoFocused)
            if (candidate !== null) {
              autoFocused.add(candidate)
              driveDepth += 1
              try {
                rendererState.root.discreteUpdates(() => {
                  dispatcher.focus.handleAutoFocus(candidate)
                })
              } finally {
                driveDepth -= 1
              }
              continue
            }
          }
        }
        if (pendingSync && driveDepth === 0 && inputDepth === 0) {
          pendingSync = false
          driveDepth += 1
          try {
            rendererState.root.flushSync()
          } finally {
            driveDepth -= 1
          }
          continue
        }
        if (pendingPaint && driveDepth === 0 && inputDepth === 0) {
          pendingPaint = false
          paintFrame()
          continue
        }
        break
      }
      if (pendingExit !== null && inputDepth === 0 && driveDepth === 0) finalizeExit()
    } finally {
      settling = false
    }
  }

  function drive(work: () => void): void {
    driveDepth += 1
    try {
      work()
    } finally {
      driveDepth -= 1
      if (driveDepth === 0) settleDriven()
    }
  }

  function exitApp(error?: Error): void {
    if (exitRequested || disposed) return
    exitRequested = true
    pendingExit = {error}
    if (driveDepth === 0 && inputDepth === 0) settleDriven()
  }

  function clearTimers(): void {
    cancelEscapeTimer()
    for (const id of timeouts.values()) clearTimeout(id)
    for (const id of intervals.values()) clearInterval(id)
    for (const id of frames.values()) clearTimeout(id)
    timeouts.clear()
    intervals.clear()
    frames.clear()
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    // Snapshot terminal state before unmounting: releasing the claims resets
    // the slots without writing, so the session restores the terminal itself.
    const restoreTitle = titleSlot.get() !== null
    const restoreTabStatus = tabStatusSlot.get() !== null
    const restoreAlternate = alternateActive
    try {
      // Every step is best-effort: a failure in one step is reported and the
      // remaining steps still run, so no listener, timer or terminal state is
      // left behind because an earlier write failed.
      tryStep(() => rendererState.root.unmount())
      if (started) {
        tryStep(() => {
          stdin.off('data', onData)
        })
        tryStep(() => {
          stdout.off('resize', onResize)
        })
        tryStep(clearTimers)
        tryStep(() => {
          if (restoreConsole === null) return
          const restore = restoreConsole
          restoreConsole = null
          restore()
        })
        tryStep(() => {
          stdin.pause?.()
        })
        tryStep(() => {
          if (rawHolders === 0) return
          rawHolders = 0
          rawModeEnabled.set(false)
          if (rawSetRawMode !== null) rawSetRawMode(false)
        })
        tryStep(() => {
          if (restoreTitle) writeRaw(encodeTitle(null))
        })
        tryStep(() => {
          if (restoreTabStatus) writeRaw(encodeTabStatus(null))
        })
        tryStep(() => {
          if (!restoreAlternate) return
          alternateActive = false
          alternateScreen.set(false)
          writeRaw(EXIT_ALT_SCREEN)
        })
        tryStep(() => {
          writeRaw(SHOW_CURSOR)
        })
      }
      tryStep(() => {
        inputListeners.clear()
      })
      tryStep(() => {
        metricsListeners.clear()
      })
      tryStep(() => {
        parser.reset()
      })
    } finally {
      resolveExit()
    }
  }

  // -- Input ------------------------------------------------------------------

  function handleResponse(response: TerminalResponse): void {
    if (response.type !== 'focus') return
    publish(focus, response.focused ? 'focused' : 'blurred')
  }

  function processEvents(events: readonly InputEvent[]): void {
    inputDepth += 1
    try {
      for (const event of events) {
        if (disposed || pendingExit !== null) break
        if (exitOnCtrlC && isCtrlC(event)) {
          exitApp(undefined)
          break
        }
        drive(() => {
          rendererState.root.discreteUpdates(() => {
            if (event.type === 'response') handleResponse(event.response)
            else dispatcher.handle(event)
            if (event.type === 'mouse') publishSelectionState()
            for (const listener of [...inputListeners]) listener(event)
          })
        })
      }
    } finally {
      inputDepth -= 1
      if (!disposed) settleDriven()
    }
  }

  function cancelEscapeTimer(): void {
    if (escapeTimer === null) return
    clearTimeout(escapeTimer)
    escapeTimer = null
  }

  /**
   * Arm the single disambiguation timer for input the parser is still holding
   * (a lone Escape, a split sequence, an open paste, or a split UTF-8 tail).
   * At the timeout the held input is resolved through the normal dispatch
   * path, so a lone Escape reaches handlers exactly as other keys do.
   */
  function armEscapeTimer(): void {
    cancelEscapeTimer()
    if (disposed) return
    const id = setTimeout(() => {
      if (escapeTimer === id) escapeTimer = null
      if (disposed) return
      // `flush` resolves everything the parser holds, so the parser cannot
      // still be pending afterwards; never re-arm here or a held fragment
      // would loop. Routing through `runScheduled` keeps the input-depth and
      // settle protocol, so the events dispatch in order and paint once.
      runScheduled(() => {
        processEvents(parser.flush())
      })
    }, ESCAPE_TIMEOUT_MS)
    escapeTimer = id
  }

  function onData(chunk: string | Uint8Array): void {
    if (disposed) return
    // New data supersedes any pending disambiguation: the parser keeps its
    // state, so a sequence split across chunks within the window stays one
    // sequence and never surfaces as Escape plus literal text.
    cancelEscapeTimer()
    processEvents(parser.feed(chunk))
    if (disposed || !parser.pending) return
    armEscapeTimer()
  }

  function onResize(): void {
    if (disposed) return
    const next = readViewport(stdout)
    const current = viewport.get()
    if (next.width === current.width && next.height === current.height) return
    viewport.set(next)
    pendingPaint = true
    requestSync()
  }

  // -- Raw mode ---------------------------------------------------------------

  function setRawMode(enabled: boolean): void {
    if (!rawModeSupported || rawSetRawMode === null) return
    if (enabled) {
      if (rawHolders === 0) {
        rawSetRawMode(true)
        publish(rawModeEnabled, true)
      }
      rawHolders += 1
      return
    }
    if (rawHolders === 0) return
    rawHolders -= 1
    if (rawHolders === 0) {
      rawModeEnabled.set(false)
      if (!disposed) requestSync()
      rawSetRawMode(false)
    }
  }

  // -- Console patching -------------------------------------------------------

  function installConsole(): void {
    // The restore covers exactly the methods that were replaced, and it is
    // registered before the first replacement: a failing assignment (a
    // non-writable console method) must still restore the ones already
    // patched, and a later restore must never treat a patched method as the
    // original.
    const replaced = new Map<(typeof CONSOLE_METHODS)[number], (...args: unknown[]) => void>()
    const restore = (): void => {
      const pending = [...replaced.entries()].reverse()
      replaced.clear()
      for (const [method, original] of pending) {
        try {
          console[method] = original
        } catch (error) {
          reportQuietly(error)
        }
      }
    }
    restoreConsole = restore
    try {
      for (const method of CONSOLE_METHODS) {
        const original = console[method]
        console[method] = (...args: unknown[]): void => {
          if (disposed) {
            original.apply(console, args)
            return
          }
          const text = format(...args)
          writeRaw(`${text}\n`)
          previousFrame = undefined
          requestFrame()
        }
        replaced.set(method, original)
      }
    } catch (error) {
      restore()
      restoreConsole = null
      throw error
    }
  }

  // -- Timing -----------------------------------------------------------------

  /** Run a timer callback as a discrete event so its updates commit before returning. */
  function runScheduled(callback: () => void): void {
    if (disposed) return
    drive(() => {
      rendererState.root.discreteUpdates(callback)
    })
  }

  const timing: TimingContextValue = {
    scheduleTimeout(callback, delayMs) {
      validateDelay('scheduleTimeout', delayMs)
      const handle = nextHandle++
      // A disposed session has no timers: a fresh unregistered handle is
      // returned and no real timer is created, so the process can exit.
      if (disposed) return handle
      const id = setTimeout(() => {
        timeouts.delete(handle)
        runScheduled(callback)
      }, delayMs)
      timeouts.set(handle, id)
      return handle
    },
    cancelTimeout(handle) {
      const id = timeouts.get(handle)
      if (id === undefined) return
      clearTimeout(id)
      timeouts.delete(handle)
    },
    scheduleInterval(callback, delayMs) {
      validateDelay('scheduleInterval', delayMs)
      const handle = nextHandle++
      if (disposed) return handle
      const id = setInterval(() => {
        runScheduled(callback)
      }, delayMs)
      intervals.set(handle, id)
      return handle
    },
    cancelInterval(handle) {
      const id = intervals.get(handle)
      if (id === undefined) return
      clearInterval(id)
      intervals.delete(handle)
    },
    requestAnimationFrame(callback) {
      const handle = nextHandle++
      if (disposed) return handle
      const id = setTimeout(() => {
        frames.delete(handle)
        const timestamp = now()
        runScheduled(() => {
          callback(timestamp)
        })
      }, FRAME_INTERVAL_MS)
      frames.set(handle, id)
      return handle
    },
    cancelAnimationFrame(handle) {
      const id = frames.get(handle)
      if (id === undefined) return
      clearTimeout(id)
      frames.delete(handle)
    },
  }

  const subscribeInput = (listener: (event: InputEvent) => void): (() => void) => {
    inputListeners.add(listener)
    return () => {
      inputListeners.delete(listener)
    }
  }
  const subscribeFocus = (listener: (focusState: TerminalFocus) => void): (() => void) => {
    return focus.subscribe(() => {
      listener(focus.get())
    })
  }
  const subscribeMetrics = (listener: () => void): (() => void) => {
    metricsListeners.add(listener)
    return () => {
      metricsListeners.delete(listener)
    }
  }
  const clearSelectionState = (): void => {
    clearSelection(dispatcher.selection)
    publishSelectionState()
  }

  const session: Session = {
    rawModeSupported,
    stdinHandle,
    stdoutHandle,
    rawModeEnabled,
    viewport,
    focus,
    selection,
    title,
    cursor,
    tabStatus,
    search,
    alternateScreen,
    setRawMode,
    subscribeInput,
    writeStdout,
    exitApp,
    clearSelection: clearSelectionState,
    subscribeFocus,
    nextOrder,
    claimTitle: (value, order) => titleSlot.claim(value, order),
    claimCursor: (value, order) => cursorSlot.claim(value, order),
    claimTabStatus: (value, order) => tabStatusSlot.claim(value, order),
    claimSearchHighlight: (query, order) => searchSlot.claim(query, order),
    claimAlternateScreen: (active, order) => alternateSlot.claim(active, order),
    subscribeMetrics,
    getMetrics,
    timing,
    render(element) {
      if (disposed) throw new Error('glyph: cannot render after unmount')
      if (!started) {
        // Attach first and mark started only when every step succeeded: a
        // failed attach rolls back the earlier steps so a retry starts clean.
        let resumed = false
        try {
          stdin.on('data', onData)
          stdout.on('resize', onResize)
          stdin.resume?.()
          resumed = true
          if (patchConsole) installConsole()
        } catch (error) {
          tryStep(() => {
            stdin.off('data', onData)
          })
          tryStep(() => {
            stdout.off('resize', onResize)
          })
          if (resumed) {
            tryStep(() => {
              stdin.pause?.()
            })
          }
          tryStep(() => {
            if (restoreConsole === null) return
            const restore = restoreConsole
            restoreConsole = null
            restore()
          })
          throw error
        }
        started = true
      }
      drive(() => {
        rendererState.root.render(wrap(element))
      })
    },
    unmount() {
      dispose()
    },
    exited,
  }
  return session
}

function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get)
}

function SessionProvider(props: {readonly session: Session; readonly children?: ReactNode}): ReactElement {
  const session = props.session
  const rawModeEnabled = useStore(session.rawModeEnabled)
  const viewport = useStore(session.viewport)
  const focus = useStore(session.focus)
  const selection = useStore(session.selection)
  const title = useStore(session.title)
  const cursor = useStore(session.cursor)
  const tabStatus = useStore(session.tabStatus)
  const search = useStore(session.search)
  const alternateScreen = useStore(session.alternateScreen)

  const app = useMemo<AppContextValue>(() => ({exit: session.exitApp}), [session])
  const stdin = useMemo<StdinContextValue>(
    () => ({
      stdin: session.stdinHandle,
      isRawModeSupported: session.rawModeSupported,
      isRawModeEnabled: rawModeEnabled,
      setRawMode: session.setRawMode,
      subscribe: session.subscribeInput,
    }),
    [session, rawModeEnabled],
  )
  const stdout = useMemo<StdoutContextValue>(
    () => ({stdout: session.stdoutHandle, write: session.writeStdout}),
    [session],
  )
  const selectionValue = useMemo<SelectionContextValue>(
    () => ({text: selection.text, hasSelection: selection.hasSelection, clear: session.clearSelection}),
    [session, selection],
  )
  const terminal = useMemo<TerminalContextValue>(
    () => ({
      viewport,
      focus,
      subscribeFocus: session.subscribeFocus,
      nextOrder: session.nextOrder,
      title,
      claimTitle: session.claimTitle,
      cursor,
      claimCursor: session.claimCursor,
      tabStatus,
      claimTabStatus: session.claimTabStatus,
      searchHighlight: search,
      claimSearchHighlight: session.claimSearchHighlight,
      alternateScreen,
      claimAlternateScreen: session.claimAlternateScreen,
      subscribeMetrics: session.subscribeMetrics,
      getMetrics: session.getMetrics,
    }),
    [session, viewport, focus, title, cursor, tabStatus, search, alternateScreen],
  )

  return createElement(
    AppContext.Provider,
    {value: app},
    createElement(
      StdinContext.Provider,
      {value: stdin},
      createElement(
        StdoutContext.Provider,
        {value: stdout},
        createElement(
          TerminalContext.Provider,
          {value: terminal},
          createElement(
            SelectionContext.Provider,
            {value: selectionValue},
            createElement(TimingContext.Provider, {value: session.timing}, props.children),
          ),
        ),
      ),
    ),
  )
}

/** Create a root whose first `render` mounts the app and attaches the session. */
export function createRoot(options?: Options): Root {
  const session = createSession(options ?? {})
  return {
    render(element) {
      session.render(element)
    },
    unmount() {
      session.unmount()
    },
    waitUntilExit() {
      return session.exited
    },
  }
}

/** Mount `element` and return the instance that controls it. */
export function render(element: ReactNode, options?: Options): Instance {
  const root = createRoot(options)
  root.render(element)
  return {
    rerender(next) {
      root.render(next)
    },
    unmount() {
      root.unmount()
    },
    waitUntilExit() {
      return root.waitUntilExit()
    },
  }
}
