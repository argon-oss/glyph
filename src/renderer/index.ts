/**
 * The renderer layer's entire public surface.
 */
export type {GlyphRoot, HostElementType, HostProps, RendererCallback, RendererCallbacks} from './types.ts'

import type {DOMElement} from '../dom/index.ts'
import {createElement} from '../dom/index.ts'
import {buildRenderer} from './host-config.ts'
import type {GlyphRoot, RendererCallbacks} from './types.ts'

/** Create a renderer bound to a fresh `glyph-root` element. */
export function createRenderer(callbacks: RendererCallbacks): GlyphRoot {
  return buildRenderer(callbacks)
}

/** Create the root DOM element a renderer or a test renders into. */
export function createRootElement(): DOMElement {
  return createElement('glyph-root')
}
