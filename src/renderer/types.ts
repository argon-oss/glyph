/**
 * Public types of the renderer layer.
 *
 * Invariant: the renderer is the only layer that knows React. It maps React
 * host elements onto the `dom/` tree and reports commits through callbacks;
 * it owns no screen, frame or input state.
 */
import type {ReactNode} from 'react'
import type {DOMElement} from '../dom/index.ts'

/** Host element types React may create. The `glyph-` prefix is the DOM element name. */
export type HostElementType = 'glyph-root' | 'glyph-box' | 'glyph-text' | 'glyph-link'

/**
 * Props accepted by host elements:
 * - `style`: the DOM style map.
 * - `textStyles`: shorthand merged into `style.text`; wins over `style.text`.
 * - `href`: link target, string only (`glyph-link`).
 * - `tabIndex`: focus order number.
 * - `autoFocus`: stored as an attribute when `true`.
 * - `ref`: a callback ref (called with the DOM element on mount and `null`
 *   on removal or unmount) or an object ref (`{current}` set the same way).
 *   React attaches it to the DOM element returned by `getPublicInstance`;
 *   it is never written as an attribute.
 * - `onClick`, `onKeyDown[Capture]`, `onFocus[Capture]`, `onBlur[Capture]`,
 *   `onPaste[Capture]`, `onMouseEnter`, `onMouseLeave`: input handlers; each
 *   must be a function and is stored in the DOM element's `handlers`
 *   attribute, read by the input dispatcher's default lookup. The handler
 *   parameter is the matching event type from `input/event-types.ts`.
 * - `children`: managed by React, ignored here.
 * Any other prop is a caller error and throws; in particular `on*` names
 * outside the handler list above are unknown props.
 */
export type HostProps = Record<string, unknown>

export type RendererCallback = () => void

export type RendererCallbacks = {
  /**
   * Called after every React commit, including commits whose DOM writes were
   * all no-ops (an unchanged rerender, `render(null)`, `unmount()`); the
   * session recomputes layout and renders from the tree. One driving call
   * can produce several commits — a discrete event containing both a sync
   * update and a transition commits the sync lane first, then the
   * transition, each with its own `onCommit` call and an intermediate tree
   * observable through the callback. A throw is captured
   * outside React's commit stack and rethrown by the driving
   * `render`/`discreteUpdates`/`flushSync` call once React has finished
   * unwinding, so the root stays usable for the next call. When one driving
   * call produces several errors, they surface together as one
   * `AggregateError`; errors reported with no driving call active (async
   * work) surface as an uncaught exception on the next macrotask.
   */
  readonly onCommit: RendererCallback
  /**
   * Called with a React error that was not caught by an error boundary.
   * When absent the error is rethrown synchronously by the driving call,
   * after React finishes its bookkeeping — or, when no driving call is
   * active, as an uncaught exception on the next macrotask. A supplied
   * callback is not wrapped by React: its throw surfaces the same way.
   */
  readonly onUncaughtError?: (error: unknown, info: {componentStack?: string | null}) => void
  /**
   * Called with an error caught by an error boundary inside the tree. When
   * absent the callback is inert — the boundary has already handled the
   * error by rendering its fallback. A supplied callback's throw surfaces
   * from the driving call as above.
   */
  readonly onCaughtError?: (error: unknown, info: {componentStack?: string | null}) => void
  /** Called with a recoverable React error. When absent the callback is inert. */
  readonly onRecoverableError?: (error: unknown, info: {componentStack?: string | null}) => void
}

export type GlyphRoot = {
  /** The root DOM element (`glyph-root`). */
  readonly element: DOMElement
  /**
   * Mount or update the tree. Synchronous: after this returns the DOM
   * reflects the new element and `onCommit` has run for its commit. A
   * component that suspends with no Suspense boundary produces no commit
   * (and no `onCommit` call) until it stops suspending. React ignores
   * empty-string children outside a text context, so `''` there creates no
   * text instance and is not an error.
   */
  render(element: ReactNode): void
  /** Tear the tree down: clears the container and unmounts components. Synchronous. */
  unmount(): void
  /** Force any pending React work to commit now (used after events/transitions). */
  flushSync(): void
  /**
   * Run `fn` inside discrete-event priority and flush synchronously
   * (events → setState commits before returning). A discrete event that
   * contains both a sync update and a transition can commit twice before
   * returning (sync lane first, then the transition, one `onCommit` each).
   * If `fn` throws, queued work still settles and the error then
   * propagates, leaving the root usable.
   */
  discreteUpdates(fn: () => void): void
}
