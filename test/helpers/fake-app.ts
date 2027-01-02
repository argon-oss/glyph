/**
 * Fake session providers for component and hook tests.
 *
 * Everything the session will own is represented as an in-memory store with
 * explicit setters and subscription counts, so tests can drive input events,
 * resizes, focus changes and the manual clock without any real stream or
 * timer.
 */
import {createElement, useMemo, useSyncExternalStore} from 'react'
import type {ReactElement, ReactNode} from 'react'
import {
  AppContext,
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
  type StdoutContextValue,
  type TabStatus,
  type TerminalContextValue,
  type TerminalFocus,
  type TimingContextValue,
  type BoxMetrics,
} from '../../src/components/index.ts'
import type {DOMElement} from '../../src/dom/index.ts'
import type {InputEvent} from '../../src/input/index.ts'
import type {Size} from '../../src/layout/index.ts'
import type {Cursor} from '../../src/frame/index.ts'

export type Store<T> = {
  get(): T
  set(next: T): void
  subscribe(listener: () => void): () => void
  listeners(): number
}

export function createStore<T>(initial: T): Store<T> {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(next) {
      if (Object.is(value, next)) return
      value = next
      for (const listener of [...listeners]) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    listeners: () => listeners.size,
  }
}

/** Subscribe a provider to one or more stores and rerender when any changes. */
function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get)
}

export type FakeClock = {
  readonly timing: TimingContextValue
  /** Run every due timer and animation frame up to and including `nowMs`. */
  advance(nowMs: number): void
  readonly activeCount: () => number
  readonly pendingFrames: () => number
  readonly now: () => number
}

export function createFakeClock(): FakeClock {
  type Timer = {readonly handle: number; readonly callback: () => void; readonly due: number; readonly interval: number | null}
  let nextHandle = 1
  let now = 0
  const timers = new Map<number, Timer>()
  const frames = new Map<number, (time: number) => void>()

  const schedule = (callback: () => void, delayMs: number, interval: number | null): number => {
    if (!Number.isFinite(delayMs) || delayMs < 0) throw new RangeError(`delay must be a finite non-negative number, got ${delayMs}`)
    const handle = nextHandle++
    timers.set(handle, {handle, callback, due: now + delayMs, interval})
    return handle
  }

  const timing: TimingContextValue = {
    scheduleTimeout: (callback, delayMs) => schedule(callback, delayMs, null),
    cancelTimeout: (handle) => {
      timers.delete(handle)
    },
    scheduleInterval: (callback, delayMs) => schedule(callback, delayMs, Math.max(1, delayMs)),
    cancelInterval: (handle) => {
      timers.delete(handle)
    },
    requestAnimationFrame: (callback) => {
      const handle = nextHandle++
      frames.set(handle, callback)
      return handle
    },
    cancelAnimationFrame: (handle) => {
      frames.delete(handle)
    },
  }

  return {
    timing,
    advance(nowMs) {
      now = nowMs
      for (;;) {
        const due = [...timers.values()].filter((timer) => timer.due <= now).sort((a, b) => a.due - b.due || a.handle - b.handle)
        const next = due[0]
        if (next === undefined) break
        if (next.interval === null) timers.delete(next.handle)
        else {
          timers.set(next.handle, {...next, due: next.due + next.interval})
        }
        next.callback()
      }
      for (const [handle, callback] of [...frames]) {
        frames.delete(handle)
        callback(now)
      }
    },
    activeCount: () => timers.size,
    pendingFrames: () => frames.size,
    now: () => now,
  }
}

export type FakeApp = {
  /** Wrap `children` in providers for every context. */
  readonly wrap: (children: ReactNode) => ReactElement
  readonly emitInput: (event: InputEvent) => void
  readonly inputSubscribers: () => number
  readonly rawModeCalls: readonly boolean[]
  readonly setRawMode: (enabled: boolean) => void
  readonly setViewport: (viewport: Size) => void
  readonly setFocus: (focus: TerminalFocus) => void
  readonly setSelection: (selection: SelectionContextValue) => void
  readonly focusSubscribers: () => number
  readonly exitCalls: readonly (Error | undefined)[]
  readonly titleCalls: readonly (string | null)[]
  readonly cursorCalls: readonly (Cursor | null)[]
  readonly tabStatusCalls: readonly (TabStatus | null)[]
  readonly searchCalls: readonly (string | null)[]
  readonly alternateScreenCalls: readonly boolean[]
  readonly writes: readonly string[]
  readonly clock: FakeClock
  readonly rawModeStore: Store<boolean>
  /** Publish painted metrics for an element; listeners fire only on a value change. */
  readonly setMetrics: (element: DOMElement | null, metrics: BoxMetrics) => void
  readonly metricsSubscribers: () => number
}

export type FakeAppOptions = {
  readonly rawModeSupported?: boolean
  readonly viewport?: Size
  readonly focus?: TerminalFocus
  readonly isRawModeEnabled?: boolean
}

export function createFakeApp(options: FakeAppOptions = {}): FakeApp {
  const rawModeCalls: boolean[] = []
  const exitCalls: (Error | undefined)[] = []
  const titleCalls: (string | null)[] = []
  const cursorCalls: (Cursor | null)[] = []
  const tabStatusCalls: (TabStatus | null)[] = []
  const searchCalls: (string | null)[] = []
  const alternateScreenCalls: boolean[] = []
  const writes: string[] = []
  const clock = createFakeClock()

  const inputListeners = new Set<(event: InputEvent) => void>()
  const rawModeSupported = options.rawModeSupported ?? true
  const rawModeStore = createStore<boolean>(options.isRawModeEnabled ?? false)
  const viewportStore = createStore<Size>(options.viewport ?? {width: 80, height: 24})
  const focusStore = createStore<TerminalFocus>(options.focus ?? 'focused')
  const selectionStore = createStore<SelectionContextValue>({text: '', hasSelection: false, clear: () => undefined})
  const titleStore = createStore<string | null>(null)
  const cursorStore = createStore<Cursor | null>(null)
  const tabStatusStore = createStore<TabStatus | null>(null)
  const searchStore = createStore<SearchHighlight | null>(null)
  const alternateStore = createStore(false)
  const titleSlot = createTerminalSlot<string | null>(null, (next) => {
    titleCalls.push(next)
    titleStore.set(next)
  })
  const cursorSlot = createTerminalSlot<Cursor | null>(null, (next) => {
    cursorCalls.push(next)
    cursorStore.set(next)
  })
  const tabStatusSlot = createTerminalSlot<TabStatus | null>(null, (next) => {
    tabStatusCalls.push(next)
    tabStatusStore.set(next)
  })
  const searchSlot = createTerminalSlot<string | null>(null, (query) => {
    searchCalls.push(query)
    searchStore.set(query === null ? null : {query, matchCount: query.length})
  })
  const alternateSlot = createTerminalSlot(false, (active) => {
    alternateScreenCalls.push(active)
    alternateStore.set(active)
  })

  const ZERO_METRICS: BoxMetrics = {width: 0, height: 0, left: 0, top: 0}
  const metricsByElement = new Map<DOMElement, BoxMetrics>()
  const metricsListeners = new Set<() => void>()
  const getMetrics = (element: DOMElement | null): BoxMetrics =>
    element === null ? ZERO_METRICS : metricsByElement.get(element) ?? ZERO_METRICS
  const subscribeMetrics = (listener: () => void): (() => void) => {
    metricsListeners.add(listener)
    return () => {
      metricsListeners.delete(listener)
    }
  }
  const setMetrics = (element: DOMElement | null, metrics: BoxMetrics): void => {
    const previous = getMetrics(element)
    if (
      previous.width === metrics.width &&
      previous.height === metrics.height &&
      previous.left === metrics.left &&
      previous.top === metrics.top
    ) {
      return
    }
    if (element !== null) {
      metricsByElement.set(element, {width: metrics.width, height: metrics.height, left: metrics.left, top: metrics.top})
    }
    for (const listener of [...metricsListeners]) listener()
  }

  const RequireAppContext = AppContext
  const appValue: AppContextValue = {
    exit: (error) => {
      exitCalls.push(error)
    },
  }

  function Providers(props: {readonly children?: ReactNode}): ReactElement {
    const rawMode = useStore(rawModeStore)
    const stdin: StdinContextValue = useMemo(
      () => ({
        stdin: {isTTY: true},
        isRawModeSupported: rawModeSupported,
        isRawModeEnabled: rawMode,
        setRawMode(enabled) {
          rawModeCalls.push(enabled)
          rawModeStore.set(enabled)
        },
        subscribe(listener) {
          inputListeners.add(listener)
          return () => {
            inputListeners.delete(listener)
          }
        },
      }),
      [rawMode],
    )
    const viewport = useStore(viewportStore)
    const focus = useStore(focusStore)
    const title = useStore(titleStore)
    const cursor = useStore(cursorStore)
    const tabStatus = useStore(tabStatusStore)
    const search = useStore(searchStore)
    const alternateScreen = useStore(alternateStore)
    const terminal: TerminalContextValue = useMemo(
      () => ({
        viewport,
        focus,
        subscribeFocus: (listener) => focusStore.subscribe(() => listener(focusStore.get())),
        title,
        nextOrder: () => titleSlot.nextOrder(),
        claimTitle: (value, order) => titleSlot.claim(value, order),
        cursor,
        claimCursor: (value, order) => cursorSlot.claim(value, order),
        tabStatus,
        claimTabStatus: (value, order) => tabStatusSlot.claim(value, order),
        searchHighlight: search,
        claimSearchHighlight: (query, order) => searchSlot.claim(query, order),
        alternateScreen,
        claimAlternateScreen: (active, order) => alternateSlot.claim(active, order),
        subscribeMetrics,
        getMetrics,
      }),
      [viewport, focus, title, cursor, tabStatus, search, alternateScreen],
    )
    const selection = useStore(selectionStore)
    const stdout: StdoutContextValue = useMemo(
      () => ({
        stdout: {isTTY: true},
        write(data) {
          writes.push(data)
        },
      }),
      [],
    )
    return createElement(
      RequireAppContext.Provider,
      {value: appValue},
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
              {value: selection},
              createElement(TimingContext.Provider, {value: clock.timing}, props.children),
            ),
          ),
        ),
      ),
    )
  }

  return {
    wrap: (children) => createElement(Providers, null, children),
    emitInput(event) {
      for (const listener of [...inputListeners]) listener(event)
    },
    inputSubscribers: () => inputListeners.size,
    get rawModeCalls() {
      return rawModeCalls
    },
    setRawMode: (enabled) => rawModeStore.set(enabled),
    setViewport: (viewport) => viewportStore.set(viewport),
    setFocus: (focus) => focusStore.set(focus),
    setSelection: (selection) => selectionStore.set(selection),
    focusSubscribers: () => focusStore.listeners(),
    get exitCalls() {
      return exitCalls
    },
    get titleCalls() {
      return titleCalls
    },
    get cursorCalls() {
      return cursorCalls
    },
    get tabStatusCalls() {
      return tabStatusCalls
    },
    get searchCalls() {
      return searchCalls
    },
    get alternateScreenCalls() {
      return alternateScreenCalls
    },
    get writes() {
      return writes
    },
    clock,
    rawModeStore,
    setMetrics,
    metricsSubscribers: () => metricsListeners.size,
  }
}

