/**
 * The screen surface used by tests: the layer's public exports plus the pool
 * internals a pool test must observe directly.
 */

export * from '../../src/screen/index.ts'
export {
  createPools,
  internChar,
  internLink,
  internStyle,
} from '../../src/screen/pools.ts'
export type {SetTextOptions} from '../../src/screen/text.ts'
