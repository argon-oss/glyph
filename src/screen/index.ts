/**
 * Public surface of the screen layer: a value-level cell grid with interned
 * pools and a patch vocabulary. Region operations and diffing live in their
 * own modules and are exported here as they are added.
 *
 * Everything outside this layer imports from this file only.
 */

export {
  createScreen,
  getCell,
  resetScreen,
  resizeScreen,
  setCell,
  type Cell,
  type CellWidth,
  type Screen,
} from './grid.ts'
export {setText, type SetTextOptions} from './text.ts'
export type {CharPool, LinkPool, Pools, StylePool} from './pools.ts'
export type {ClearPatch, CursorPatch, Patch, TextPatch} from './patch.ts'
export {
  blitRegion,
  clearRegion,
  fillBackground,
  markNoSelect,
  shiftRows,
} from './region.ts'
export {diff} from './diff.ts'
