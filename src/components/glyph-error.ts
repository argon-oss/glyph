/**
 * The error value the session hands to `ErrorOverview`.
 *
 * Invariant: a `GlyphError` always carries a non-empty `code`, the original
 * `cause` chain (the constructor argument, possibly `undefined`) and the
 * React component stack when one was captured.
 */

export type GlyphErrorInit = {
  readonly code: string
  readonly message: string
  readonly cause?: unknown
  readonly componentStack?: string | null
}

export class GlyphError extends Error {
  readonly code: string
  readonly componentStack: string | null

  constructor(init: GlyphErrorInit) {
    super(init.message, {cause: init.cause})
    this.name = 'GlyphError'
    if (init.code === '') throw new TypeError('glyph: GlyphError code must not be empty')
    this.code = init.code
    this.componentStack = init.componentStack ?? null
  }
}
