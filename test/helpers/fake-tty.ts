/**
 * Fake TTY harness for session integration tests.
 *
 * A fake stdin is an event-emitting readable stream with raw-mode tracking
 * and listener counts; a fake stdout captures written bytes and exposes a
 * resizable viewport. Neither touches the process.
 */

export type FakeStdin = {
  readonly isTTY: boolean
  isRaw: boolean
  encoding: string | null
  rawModeCalls: readonly boolean[]
  /** Data listeners currently attached. */
  readonly dataListeners: () => number
  resumeCalls: () => number
  pauseCalls: () => number
  isPaused: () => boolean
  on(event: 'data', listener: (chunk: string | Uint8Array) => void): FakeStdin
  off(event: 'data', listener: (chunk: string | Uint8Array) => void): FakeStdin
  resume(): FakeStdin
  pause(): FakeStdin
  setRawMode(enabled: boolean): FakeStdin
  /** Deliver a chunk to the attached data listeners. */
  emit(chunk: string | Uint8Array): void
}

export type FakeStdinOptions = {
  readonly isTTY?: boolean
  readonly rawModeSupported?: boolean
}

export function createFakeStdin(options: FakeStdinOptions = {}): FakeStdin {
  const listeners = new Set<(chunk: string | Uint8Array) => void>()
  const rawModeCalls: boolean[] = []
  let resumeCalls = 0
  let pauseCalls = 0
  let isPaused = true
  const stream: FakeStdin = {
    isTTY: options.isTTY ?? true,
    isRaw: false,
    encoding: null,
    rawModeCalls,
    dataListeners: () => listeners.size,
    resumeCalls: () => resumeCalls,
    pauseCalls: () => pauseCalls,
    isPaused: () => isPaused,
    on(_event, listener) {
      listeners.add(listener)
      return stream
    },
    off(_event, listener) {
      listeners.delete(listener)
      return stream
    },
    resume() {
      resumeCalls += 1
      isPaused = false
      return stream
    },
    pause() {
      pauseCalls += 1
      isPaused = true
      return stream
    },
    setRawMode(enabled) {
      rawModeCalls.push(enabled)
      stream.isRaw = enabled
      return stream
    },
    emit(chunk) {
      for (const listener of [...listeners]) listener(chunk)
    },
  }
  if (options.rawModeSupported === false) {
    // A non-TTY stream has no raw mode at all.
    Object.assign(stream, {setRawMode: undefined})
  }
  return stream
}

export type FakeStdout = {
  readonly isTTY: boolean
  columns: number | undefined
  rows: number | undefined
  readonly chunks: string[]
  readonly bytes: () => string
  /** Bytes written since the previous call. */
  readonly take: () => string
  readonly resizeListeners: () => number
  on(event: 'resize', listener: () => void): FakeStdout
  off(event: 'resize', listener: () => void): FakeStdout
  write(data: string): boolean
  /** Change the viewport and notify resize listeners. */
  resize(columns: number, rows: number): void
}

export function createFakeStdout(options: {readonly isTTY?: boolean; readonly columns?: number; readonly rows?: number} = {}): FakeStdout {
  const listeners = new Set<() => void>()
  const chunks: string[] = []
  let taken = 0
  const stream: FakeStdout = {
    isTTY: options.isTTY ?? true,
    columns: options.columns ?? 80,
    rows: options.rows ?? 24,
    chunks,
    bytes: () => chunks.join(''),
    take: () => {
      const out = chunks.slice(taken).join('')
      taken = chunks.length
      return out
    },
    resizeListeners: () => listeners.size,
    on(_event, listener) {
      listeners.add(listener)
      return stream
    },
    off(_event, listener) {
      listeners.delete(listener)
      return stream
    },
    write(data) {
      chunks.push(data)
      return true
    },
    resize(columns, rows) {
      stream.columns = columns
      stream.rows = rows
      for (const listener of [...listeners]) listener()
    },
  }
  return stream
}

export type FakeStderr = {
  readonly chunks: string[]
  readonly bytes: () => string
  write(data: string): boolean
}

export function createFakeStderr(): FakeStderr {
  const chunks: string[] = []
  return {
    chunks,
    bytes: () => chunks.join(''),
    write(data) {
      chunks.push(data)
      return true
    },
  }
}
