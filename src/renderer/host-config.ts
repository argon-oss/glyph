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
import {ConcurrentRoot, DefaultEventPriority, NoEventPriority} from 'react-reconciler/constants.js'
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
}

type ErrorInfo = {componentStack?: string | null}

function deferredThrow(error: unknown): void {
  // No callback was installed for this error class. Fail loud on the next
  // macrotask instead of swallowing it; tests and sessions install callbacks.
  setTimeout(() => {
    throw error
  }, 0)
}

function errorReporter(
  callback: ((error: unknown, info: ErrorInfo) => void) | undefined,
): (error: unknown, info: ErrorInfo) => void {
  return callback ?? ((error) => deferredThrow(error))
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
    rendererVersion: '0.0.0',
    rendererPackageName: 'glyph',
    extraDevToolsConfig: null,
    // React binds its own console replays through this; glyph installs its
    // own error callbacks, so the binding only has to preserve the arguments.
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
      callbacks.onCommit()
    },
    preparePortalMount: () => undefined,
    scheduleTimeout: (callback, delay) => setTimeout(callback, delay),
    cancelTimeout: (id) => {
      clearTimeout(id)
    },
    noTimeout: -1,
    // React's root-schedule microtask goes through the renderer's explicit
    // queue so `flushSync` can commit a queued transition before returning.
    supportsMicrotasks: true,
    scheduleMicrotask: (fn) => {
      state.microtasks.schedule(fn)
    },
    isPrimaryRenderer: true,
    warnsIfNotActing: false,
    getInstanceFromNode: () => null,
    beforeActiveInstanceBlur: () => undefined,
    afterActiveInstanceBlur: () => undefined,
    prepareScopeUpdate: () => undefined,
    getInstanceFromScope: () => null,
    detachDeletedInstance: () => undefined,

    // -- Mutation -------------------------------------------------------------
    appendChild(parent, child) {
      appendChild(parent, child)
    },
    appendChildToContainer(container, child) {
      appendChild(container, child)
    },
    insertBefore(parent, child, beforeChild) {
      insertBefore(parent, child, beforeChild)
    },
    insertInContainerBefore(container, child, beforeChild) {
      insertBefore(container, child, beforeChild)
    },
    removeChild(parent, child) {
      removeChild(parent, child)
    },
    removeChildFromContainer(container, child) {
      removeChild(container, child)
    },
    commitTextUpdate(textInstance, _oldText, newText) {
      setTextNodeValue(textInstance, newText)
    },
    commitMount: () => undefined,
    commitUpdate(instance, type, previousProps, nextProps) {
      // `type` is the React type; a nested `glyph-text` instance is stored as
      // `glyph-virtual-text`, so the DOM name is the element's own.
      updateProps(instance, instance.nodeName, previousProps, nextProps)
    },
    hideInstance(instance) {
      // Style carriers (virtual text, links) own no layout node; their text
      // children are hidden through `hideTextInstance`.
      if (instance.layout === null) return
      instance.layout.setDisplay(LayoutDisplay.None)
      markDirty(instance)
    },
    unhideInstance(instance, props) {
      const layout = instance.layout
      if (layout === null) return
      // `setStyle` would skip an unchanged style, leaving the hidden display
      // in place, so restore the display the effective style asks for.
      const display = effectiveStyle(props).layout?.display ?? LayoutDisplay.Flex
      if (layout.getDisplay() === display) return
      layout.setDisplay(display)
      markDirty(instance)
    },
    hideTextInstance(textInstance) {
      setTextNodeValue(textInstance, '')
    },
    unhideTextInstance(textInstance, text) {
      setTextNodeValue(textInstance, text)
    },
    clearContainer(container) {
      for (const child of [...container.children]) removeChild(container, child)
    },

    // -- Priority -------------------------------------------------------------
    setCurrentUpdatePriority(priority) {
      state.priority = priority
    },
    getCurrentUpdatePriority: () => state.priority,
    resolveUpdatePriority: () => (state.priority === NoEventPriority ? DefaultEventPriority : state.priority),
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
  const state: RendererState = {priority: NoEventPriority, microtasks: createMicrotaskQueue()}
  const config = createHostConfig(callbacks, state)
  const reconciler = createReconciler(config)
  const handle = createContainer(
    reconciler,
    element,
    errorReporter(callbacks.onUncaughtError),
    errorReporter(callbacks.onCaughtError),
    errorReporter(callbacks.onRecoverableError),
  )

  // A transition is queued on React's root-schedule microtask. Inside
  // `flushSyncFromReconciler` the renderer drains that queue, so the root is
  // scheduled and React's sync-lane flush commits the transition before this
  // returns. `flushPassiveEffects` runs effects the commit scheduled, which
  // keeps layout/effect callbacks from sliding to a later task.
  const flush = (): void => {
    reconciler.flushSyncFromReconciler(() => {
      state.microtasks.drain()
      reconciler.flushSyncWork()
    })
    reconciler.flushPassiveEffects()
  }

  return {
    element,
    render(node: ReactNode): void {
      reconciler.updateContainerSync(node, handle, null, null)
      flush()
    },
    unmount(): void {
      reconciler.updateContainerSync(null, handle, null, null)
      flush()
    },
    flushSync: flush,
    discreteUpdates(fn: () => void): void {
      reconciler.flushSyncFromReconciler(() => {
        reconciler.discreteUpdates(
          () => {
            fn()
            state.microtasks.drain()
            reconciler.flushSyncWork()
          },
          undefined,
          undefined,
          undefined,
          undefined,
        )
      })
      reconciler.flushPassiveEffects()
    },
  }
}
