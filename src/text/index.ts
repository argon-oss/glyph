/**
 * Public surface of the text layer: grapheme-aware measurement, wrapping,
 * tab expansion and SGR emission.
 *
 * Everything outside this layer imports from this file only.
 */

export type {TextWrapMode} from './types.ts'
export {styleToSgr, type SgrEmission} from './sgr.ts'
export {expandTabs} from './tabstops.ts'
export {stringWidth} from './width.ts'
export {wrapText} from './wrap.ts'
