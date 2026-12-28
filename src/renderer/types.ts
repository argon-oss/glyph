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
 * - `children`: managed by React, ignored here.
 * Any other prop is a caller error and throws.
 */
export type HostProps = Record<string, unknown>

export type RendererCallback = () => void

export type RendererCallbacks = {
  /** Called after every commit (React's resetAfterCommit): the tree changed; the session computes layout and renders. */
  readonly onCommit: RendererCallback
  /** Called with a React error that was not caught by an error boundary (for GlyphError/host error reporting in session). */
  readonly onUncaughtError?: (error: unknown, info: {componentStack?: string | null}) => void
  /** Called with an error caught by an error boundary inside the tree. */
  readonly onCaughtError?: (error: unknown, info: {componentStack?: string | null}) => void
  readonly onRecoverableError?: (error: unknown, info: {componentStack?: string | null}) => void
}

export type GlyphRoot = {
  /** The root DOM element (`glyph-root`). */
  readonly element: DOMElement
  /** Mount or update the tree. Synchronous: after this returns the DOM reflects the new element. */
  render(element: ReactNode): void
  /** Tear the tree down: clears the container and unmounts components. Synchronous. */
  unmount(): void
  /** Force any pending React work to commit now (used after events/transitions). */
  flushSync(): void
  /** Run `fn` inside discrete-event priority and flush synchronously (events → setState commits before returning). */
  discreteUpdates(fn: () => void): void
}
