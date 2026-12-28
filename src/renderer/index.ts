/**
 * The renderer layer's entire public surface.
 */
export type {GlyphRoot, HostElementType, HostProps, RendererCallback, RendererCallbacks} from './types.ts'

import {buildRenderer} from './host-config.ts'
import type {GlyphRoot, RendererCallbacks} from './types.ts'

/** Create a renderer bound to a fresh `glyph-root` element. */
export function createRenderer(callbacks: RendererCallbacks): GlyphRoot {
  return buildRenderer(callbacks)
}
