/**
 * The React host config that maps host elements onto the `dom/` tree.
 *
 * Invariants:
 * - Every DOM mutation happens through `dom/index.ts`; the renderer never
 *   writes `children`, `style`, `attributes` or `parent` directly.
 * - The host context carries exactly one fact: whether text strings are
 *   allowed at this position. It is computed before any instance is created.
 * - A prop is validated before the first DOM write, so a rejected prop leaves
 *   the element unchanged.
 * - The renderer is synchronous: a commit is immediately ready, and the root
 *   drains React's root-schedule microtasks when asked to flush, so work a
 *   transition queued is committed in the same call stack that flushes it.
 */
import {createContext} from 'react'
import type {ReactNode} from 'react'
import createReconciler from 'react-reconciler'
import type ReactReconciler from 'react-reconciler'
import {ConcurrentRoot, DefaultEventPriority, DiscreteEventPriority, NoEventPriority} from 'react-reconciler/constants.js'
import {
  appendChild,
  createElement,
  createText,
  insertBefore,
  markDirty,
  removeChild,
  setTextNodeValue,
} from '../dom/index.ts'
import type {DOMElement, DOMNode, TextNode} from '../dom/index.ts'
import {LayoutDisplay} from '../layout/index.ts'
import {childHostContext, resolveElementName, assertTextAllowed, rootHostContext} from './host-context.ts'
import type {HostContext} from './host-context.ts'
import {createMicrotaskQueue} from './microtasks.ts'
import {applyProps, effectiveStyle, updateProps} from './props.ts'
import type {GlyphRoot, HostElementType, HostProps, RendererCallbacks} from './types.ts'

/** Suspensey-commit state: glyph host instances are ready at once, so nothing is ever recorded. */
type SuspendedCommitState = {readonly suspended: readonly DOMElement[]}

/** Opaque handle to the React fiber root; never inspected by the renderer. */
type RootHandle = object

type TimeoutHandle = ReturnType<typeof setTimeout>

type Reconciler = ReactReconciler.Reconciler<
  DOMElement,
  DOMElement,
  TextNode,
  never,
  never,
  DOMNode,
  never
>

type RendererState = {
  /** Update priority stored by React through `setCurrentUpdatePriority`. */
  priority: number
  readonly microtasks: ReturnType<typeof createMicrotaskQueue>
  /** Number of nested driving calls on the stack; zero means no synchronous call owns current work. */
  drivingDepth: number
  /** Errors recorded during the current outermost driving call, in occurrence order. */
  errors: unknown[]
  /** Component errors reported with no driving call active, surfaced on the next macrotask ahead of callback errors. */
  asyncUncaughtErrors: unknown[]
  /** Callback errors reported with no driving call active, surfaced after the component errors above. */
  asyncCallbackErrors: unknown[]
  asyncErrorScheduled: boolean
  /** True only while the outermost driving call is settling (see `drive`). */
  settling: boolean
  /** Intended value of each text node blanked by a hidden carrier, keyed weakly so removed nodes are collected. */
  readonly hiddenText: WeakMap<TextNode, string>
  /** Style-carrier elements (no layout node) currently hidden by React. */
  readonly hiddenRoots: WeakSet<DOMElement>
  /** Raw text nodes currently hidden by React. */
  readonly hiddenTexts: WeakSet<TextNode>
}

function collectTextNodes(node: DOMNode, out: TextNode[]): void {
  if (node.nodeName === '#text') {
    out.push(node)
    return
  }
  for (const child of node.children) collectTextNodes(child, out)
}

/** A text node is hidden when a hidden carrier or the node itself is marked. */
function isTextHidden(state: RendererState, text: TextNode): boolean {
  if (state.hiddenTexts.has(text)) return true
  let parent = text.parent
  while (parent !== null) {
    if (state.hiddenRoots.has(parent)) return true
    parent = parent.parent
  }
  return false
}

/** Stash the intended value (first hide wins) and blank the node. */
function stashAndBlank(state: RendererState, text: TextNode): void {
  if (!state.hiddenText.has(text)) state.hiddenText.set(text, text.nodeValue)
  setTextNodeValue(text, '')
}

function restoreText(state: RendererState, text: TextNode): void {
  if (isTextHidden(state, text)) return
  const stashed = state.hiddenText.get(text)
  if (stashed === undefined) return
  state.hiddenText.delete(text)
  setTextNodeValue(text, stashed)
}

/** Blank or restore every text node under `root` according to current marks. */
function syncHiddenText(state: RendererState, root: DOMNode): void {
  const texts: TextNode[] = []
  collectTextNodes(root, texts)
  for (const text of texts) {
    if (isTextHidden(state, text)) stashAndBlank(state, text)
    else restoreText(state, text)
  }
}

type ErrorInfo = {componentStack?: string | null}

/** Upper bound on settle passes; past it the tree is scheduling work forever. */
const MAX_FLUSH_ITERATIONS = 100

const MULTIPLE_ERRORS_MESSAGE = 'glyph: multiple errors occurred during one render call'

/** Throw a recorded error list as-is when single, aggregated when several. */
function throwRecordedErrors(errors: readonly unknown[]): void {
  if (errors.length === 0) return
  if (errors.length === 1) throw errors[0]
  throw new AggregateError(errors, MULTIPLE_ERRORS_MESSAGE)
}

/**
 * Capture an error raised inside React's bookkeeping (a user callback, or an
 * uncaught error with no callback) without throwing through React. During a
 * driving call the error joins that call's list in occurrence order; with no
 * driving call active it is surfaced on the next macrotask as an uncaught
 * exception — component errors first, so a commit-callback error from the
 * same async commit can never shadow the component error that caused it.
 */
function recordError(state: RendererState, error: unknown, origin: 'uncaught' | 'callback'): void {
  if (state.drivingDepth > 0) {
    state.errors.push(error)
    return
  }
  if (origin === 'uncaught') state.asyncUncaughtErrors.push(error)
  else state.asyncCallbackErrors.push(error)
  if (state.asyncErrorScheduled) return
  state.asyncErrorScheduled = true
  setTimeout(() => {
    state.asyncErrorScheduled = false
    const errors = [...state.asyncUncaughtErrors, ...state.asyncCallbackErrors]
    state.asyncUncaughtErrors = []
    state.asyncCallbackErrors = []
    throwRecordedErrors(errors)
  }, 0)
}

function consoleFor(methodName: string): (...args: unknown[]) => void {
  switch (methodName) {
    case 'error':
      return console.error
    case 'warn':
      return console.warn
    case 'info':
      return console.info
    case 'debug':
      return console.debug
    default:
      // DevTools replays can name methods outside the standard console set;
      // fall back to log rather than dropping the arguments.
      return console.log
  }
}

/**
 * react-reconciler 0.34 reads ten arguments; its published types declare an
 * eleventh `transitionCallbacks` that the runtime ignores. `Reflect.apply`
 * passes exactly the ten the runtime reads, with no type suppression.
 */
function createContainer(
  reconciler: Reconciler,
  container: DOMElement,
  onUncaughtError: (error: unknown, info: ErrorInfo) => void,
  onCaughtError: (error: unknown, info: ErrorInfo) => void,
  onRecoverableError: (error: unknown, info: ErrorInfo) => void,
): RootHandle {
  const args: unknown[] = [
    container,
    ConcurrentRoot,
    null,
    false,
    null,
    '',
    onUncaughtError,
    onCaughtError,
    onRecoverableError,
    // View transitions do not exist in a terminal; the default indicator is a no-op.
    () => undefined,
  ]
  return Reflect.apply(reconciler.createContainer, reconciler, args)
}

function createHostConfig(
  callbacks: RendererCallbacks,
  state: RendererState,
): ReactReconciler.HostConfig<
  HostElementType,
  HostProps,
  DOMElement,
  DOMElement,
  TextNode,
  never,
  never,
  never,
  never,
  DOMNode,
  HostContext,
  never,
  TimeoutHandle,
  -1,
  null,
  SuspendedCommitState,
  null,
  never,
  never,
  never
> {
  return {
    supportsMutation: true,
    supportsPersistence: false,
    supportsHydration: false,
    // Reported to DevTools as this renderer's version; glyph has no released
    // version line of its own yet.
    rendererVersion: '0.0.0',
    rendererPackageName: 'glyph',
    extraDevToolsConfig: null,
    // React DevTools-only replay hook: React binds console writes it wants
    // reflected through this. Glyph installs its own error callbacks, so
    // the binding only has to preserve the method and arguments.
    bindToConsole(methodName, args, badgeName) {
      const write = consoleFor(methodName)
      return () => {
        write(`[${badgeName}]`, ...args)
      }
    },

    // -- Core -----------------------------------------------------------------
    createInstance(type, props, _rootContainer, hostContext) {
      const name = resolveElementName(type, hostContext)
      const element = createElement(name)
      applyProps(element, name, props)
      return element
    },
    createTextInstance(text, _rootContainer, hostContext) {
      assertTextAllowed(text, hostContext)
      return createText(text)
    },
    appendInitialChild(parent, child) {
      appendChild(parent, child)
      syncHiddenText(state, child)
    },
    // `autoFocus` is stored as an attribute and consumed by the input layer,
    // so there is no mount-time work for the renderer to request.
    finalizeInitialChildren: () => false,
    // Text is always carried by explicit DOM text nodes so its styling and
    // measurement have a single representation.
    shouldSetTextContent: () => false,
    getRootHostContext: () => rootHostContext(),
    getChildHostContext: (parent, type) => childHostContext(parent, type),
    getPublicInstance: (instance) => instance,
    prepareForCommit: () => null,
    resetAfterCommit: () => {
      // The user's callback must not throw through React's commit stack:
      // the reconciler does not unwind its flush bookkeeping when this hook
      // throws, which wedges every later commit. Capture the error and let
      // the renderer call that drove the commit rethrow it once React is
      // clean (see `drive`).
      try {
        callbacks.onCommit()
      } catch (error) {
        recordError(state, error, 'callback')
      }
    },
    preparePortalMount: () => undefined,
    scheduleTimeout: (callback, delay) => setTimeout(callback, delay),
    cancelTimeout: (id) => {
      clearTimeout(id)
    },
    // Sentinel meaning "no timeout id" (mirrors the DOM host config); React
    // compares scheduled timeout handles against it.
    noTimeout: -1,
    // React's root-schedule microtask goes through the renderer's explicit
    // queue so `flushSync` can commit a queued transition before returning.
    supportsMicrotasks: true,
    scheduleMicrotask: (fn) => {
      state.microtasks.schedule(fn)
    },
    isPrimaryRenderer: true,
    // React DOM's missing-act() dev warning targets DOM test environments; a
    // terminal renderer never runs inside act(), so it must not warn.
    warnsIfNotActing: false,
    getInstanceFromNode: () => null,
    beforeActiveInstanceBlur: () => undefined,
    afterActiveInstanceBlur: () => undefined,
    prepareScopeUpdate: () => undefined,
    getInstanceFromScope: () => null,
    // Refs need no host-side cleanup here: the reconciler attaches and
    // detaches them itself against `getPublicInstance` — a callback ref is
    // called with the element on mount and with null on removal or unmount,
    // and an object ref's `current` is set and nulled the same way.
    detachDeletedInstance: () => undefined,

    // -- Mutation -------------------------------------------------------------
    appendChild(parent, child) {
      appendChild(parent, child)
      syncHiddenText(state, child)
    },
    appendChildToContainer(container, child) {
      appendChild(container, child)
      syncHiddenText(state, child)
    },
    insertBefore(parent, child, beforeChild) {
      insertBefore(parent, child, beforeChild)
      syncHiddenText(state, child)
    },
    insertInContainerBefore(container, child, beforeChild) {
      insertBefore(container, child, beforeChild)
      syncHiddenText(state, child)
    },
    removeChild(parent, child) {
      removeChild(parent, child)
    },
    removeChildFromContainer(container, child) {
      removeChild(container, child)
    },
    commitTextUpdate(textInstance, _oldText, newText) {
      // While hidden the new value goes to the stash, so an update cannot
      // reappear in the visible text before the subtree is unhidden.
      if (isTextHidden(state, textInstance)) {
        state.hiddenText.set(textInstance, newText)
        setTextNodeValue(textInstance, '')
        return
      }
      setTextNodeValue(textInstance, newText)
    },
    commitMount: () => undefined,
    commitUpdate(instance, _type, previousProps, nextProps) {
      // The React type is irrelevant here; a nested `glyph-text` instance is
      // stored as `glyph-virtual-text`, so the DOM name is the element's own.
      updateProps(instance, instance.nodeName, previousProps, nextProps)
    },
    hideInstance(instance) {
      // React calls this only on the direct host instance of a hidden
      // subtree. A layout-owning instance hides through display-none; a
      // style carrier (virtual text, link) owns no layout node, so its
      // text descendants are blanked into the stash instead, or they would
      // leak into an ancestor text element's plain text.
      if (instance.layout === null) {
        state.hiddenRoots.add(instance)
        syncHiddenText(state, instance)
        return
      }
      instance.layout.setDisplay(LayoutDisplay.None)
      markDirty(instance)
    },
    unhideInstance(instance, props) {
      const layout = instance.layout
      if (layout === null) {
        state.hiddenRoots.delete(instance)
        syncHiddenText(state, instance)
        return
      }
      // `setStyle` would skip an unchanged style, leaving the hidden display
      // in place, so restore the display the effective style asks for.
      const display = effectiveStyle(props).layout?.display ?? LayoutDisplay.Flex
      if (layout.getDisplay() === display) return
      layout.setDisplay(display)
      markDirty(instance)
    },
    hideTextInstance(textInstance) {
      state.hiddenTexts.add(textInstance)
      stashAndBlank(state, textInstance)
    },
    unhideTextInstance(textInstance, text) {
      state.hiddenTexts.delete(textInstance)
      if (isTextHidden(state, textInstance)) {
        // Still under a hidden carrier: refresh the stash with React's
        // current text and stay blank.
        state.hiddenText.set(textInstance, text)
        setTextNodeValue(textInstance, '')
        return
      }
      const stashed = state.hiddenText.get(textInstance)
      state.hiddenText.delete(textInstance)
      setTextNodeValue(textInstance, stashed ?? text)
    },
    clearContainer(container) {
      for (const child of [...container.children]) removeChild(container, child)
    },

    // -- Priority -------------------------------------------------------------
    setCurrentUpdatePriority(priority) {
      state.priority = priority
    },
    getCurrentUpdatePriority: () => state.priority,
    // While the renderer is settling, every update React asks us to lane is
    // admitted at the discrete (sync-flushable) lane: passive effects run at
    // default priority, and a default-lane update would otherwise sit in
    // React's Scheduler past the synchronous flush this renderer promises.
    resolveUpdatePriority: () =>
      state.settling
        ? DiscreteEventPriority
        : state.priority === NoEventPriority
          ? DefaultEventPriority
          : state.priority,
    resetFormInstance: () => undefined,
    // Post-paint work in a terminal is the commit itself: the frame is already
    // on its way when the commit ends, so the callback runs immediately.
    requestPostPaintCallback(callback) {
      callback(performance.now())
    },

    // -- Events ---------------------------------------------------------------
    // Discrete events are entered through `GlyphRoot.discreteUpdates`, which
    // raises the update priority itself; there is no DOM event system to
    // classify here.
    trackSchedulerEvent: () => undefined,
    resolveEventType: () => null,
    // -1.1 is React's "no event timestamp" sentinel (the value React DOM
    // reports when no DOM event carries a time); glyph has no DOM events.
    resolveEventTimeStamp: () => -1.1,

    // -- Transitions and Suspense --------------------------------------------
    // A transition is admitted eagerly: the terminal has no off-screen paint
    // phase to hide an in-progress update in, so the update is rendered and
    // committed as soon as the flush runs rather than being deferred behind
    // a scheduler timeout.
    shouldAttemptEagerTransition: () => true,
    // Host instances are ready the moment they exist: there is nothing that
    // can delay a commit, so no instance ever suspends its own commit.
    maySuspendCommit: () => false,
    maySuspendCommitOnUpdate: () => false,
    maySuspendCommitInSyncRender: () => false,
    // Nothing to preload: an instance's content is part of the DOM tree.
    preloadInstance: () => true,
    startSuspendingCommit: () => ({suspended: []}),
    suspendInstance: () => undefined,
    // View transitions are not part of the terminal renderer; an active view
    // transition never waits on anything.
    suspendOnActiveViewTransition: () => undefined,
    // A commit is ready immediately, so React commits without deferring.
    waitForCommitToBeReady: () => null,
    getSuspendedCommitReason: () => null,
    NotPendingTransition: null,
    HostTransitionContext: createContext<null>(null),
  }
}

export function buildRenderer(callbacks: RendererCallbacks): GlyphRoot {
  const element = createElement('glyph-root')
  const state: RendererState = {
    priority: NoEventPriority,
    microtasks: createMicrotaskQueue(),
    drivingDepth: 0,
    errors: [],
    asyncUncaughtErrors: [],
    asyncCallbackErrors: [],
    asyncErrorScheduled: false,
    settling: false,
    hiddenText: new WeakMap(),
    hiddenRoots: new WeakSet(),
    hiddenTexts: new WeakSet(),
  }
  const config = createHostConfig(callbacks, state)
  const reconciler = createReconciler(config)

  // Absent caught/recoverable callbacks are inert: a boundary already handled
  // a caught error, and a recoverable error needs no action. A supplied
  // callback that throws is captured by `recordError`, never thrown back
  // into React's bookkeeping.
  const reportCaughtError = (error: unknown, info: ErrorInfo): void => {
    const callback = callbacks.onCaughtError
    if (callback === undefined) return
    try {
      callback(error, info)
    } catch (thrown) {
      recordError(state, thrown, 'callback')
    }
  }
  const reportRecoverableError = (error: unknown, info: ErrorInfo): void => {
    const callback = callbacks.onRecoverableError
    if (callback === undefined) return
    try {
      callback(error, info)
    } catch (thrown) {
      recordError(state, thrown, 'callback')
    }
  }
  // An uncaught error with no callback fails loud through `recordError`: by
  // the driving call when there is one, otherwise on the next macrotask.
  const reportUncaughtError = (error: unknown, info: ErrorInfo): void => {
    const callback = callbacks.onUncaughtError
    if (callback === undefined) {
      recordError(state, error, 'uncaught')
      return
    }
    try {
      callback(error, info)
    } catch (thrown) {
      recordError(state, thrown, 'callback')
    }
  }

  const handle = createContainer(
    reconciler,
    element,
    reportUncaughtError,
    reportCaughtError,
    reportRecoverableError,
  )

  // Drives React work until the root is quiescent. One pass flushes sync
  // work, drains the root-schedule microtasks, flushes sync work again,
  // then passive effects. Any of those can schedule more work (a setState or
  // startTransition from a layout or passive effect), so the pass repeats
  // while work was done or new microtasks were queued, up to a bound that
  // names the likely cause. Only the outermost driving call settles: an
  // inner call (an effect or onCommit calling back into the root) performs
  // its synchronous work and leaves settling to the outer loop, which keeps
  // iterating until nothing is pending.
  const settle = (): void => {
    for (let iteration = 0; iteration < MAX_FLUSH_ITERATIONS; iteration++) {
      let didWork = false
      reconciler.flushSyncFromReconciler(() => {
        // Sync work first: its layout effects may start transitions, and
        // draining first would run React's schedule callback, which
        // clears the event-transition lane those transitions rely on for
        // eager admission. The second flush admits whatever the drained
        // schedule callback left sync.
        reconciler.flushSyncWork()
        if (state.microtasks.drain()) didWork = true
        reconciler.flushSyncWork()
      })
      if (reconciler.flushPassiveEffects()) didWork = true
      if (state.microtasks.size() > 0) didWork = true
      if (!didWork) return
    }
    throw new Error(
      `glyph: flush did not settle after ${MAX_FLUSH_ITERATIONS} iterations; ` +
        'an effect or render is likely scheduling updates unconditionally',
    )
  }

  // Owns one synchronous driving call (`render`, `unmount`, `flushSync`,
  // `discreteUpdates`). The outermost call empties the error list on entry
  // and on exit, so no error can leak into a later call; every error
  // recorded during the call surfaces from it, aggregated when several.
  const drive = (work: () => void): void => {
    const outermost = state.drivingDepth === 0
    if (outermost) {
      state.errors = []
      state.settling = true
    }
    state.drivingDepth += 1
    let failure: {readonly error: unknown} | null = null
    try {
      work()
      if (outermost) settle()
    } catch (error) {
      failure = {error}
    }
    state.drivingDepth -= 1
    if (!outermost) {
      if (failure !== null) throw failure.error
      return
    }
    state.settling = false
    const errors = state.errors
    state.errors = []
    if (failure !== null) {
      if (errors.length === 0) throw failure.error
      throw new AggregateError([...errors, failure.error], MULTIPLE_ERRORS_MESSAGE)
    }
    throwRecordedErrors(errors)
  }

  return {
    element,
    render(node: ReactNode): void {
      drive(() => {
        reconciler.updateContainerSync(node, handle, null, null)
      })
    },
    unmount(): void {
      drive(() => {
        reconciler.updateContainerSync(null, handle, null, null)
      })
    },
    flushSync(): void {
      drive(() => undefined)
    },
    discreteUpdates(fn: () => void): void {
      // The caller's throw is recorded, not propagated through React's
      // discrete-update bookkeeping, so queued work still settles and the
      // root stays usable; `drive` surfaces it once quiescent.
      drive(() => {
        reconciler.flushSyncFromReconciler(() => {
          reconciler.discreteUpdates(
            () => {
              try {
                fn()
              } catch (error) {
                recordError(state, error, 'callback')
              }
              reconciler.flushSyncWork()
              state.microtasks.drain()
              reconciler.flushSyncWork()
            },
            undefined,
            undefined,
            undefined,
            undefined,
          )
        })
      })
    },
  }
}
