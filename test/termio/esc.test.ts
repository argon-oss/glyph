import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseEsc} from '../../src/termio/esc.ts'
import type {Action} from '../../src/termio/index.ts'

function esc(chars: string): Action {
  return parseEsc(chars)
}

test('ESC c is a full reset (RIS)', () => {
  assert.deepEqual(esc('c'), {type: 'reset'})
})

test('ESC 7 / ESC 8 save and restore the cursor (DECSC/DECRC)', () => {
  assert.deepEqual(esc('7'), {type: 'cursorSave'})
  assert.deepEqual(esc('8'), {type: 'cursorRestore'})
})

test('ESC D / ESC M / ESC E are index, reverse index and next line', () => {
  assert.deepEqual(esc('D'), {type: 'cursor', direction: 'down', count: 1})
  assert.deepEqual(esc('M'), {type: 'cursor', direction: 'up', count: 1})
  assert.deepEqual(esc('E'), {type: 'cursor', direction: 'nextLine', count: 1})
})

test('uninterpreted ESC sequences surface as unknown with the full sequence', () => {
  for (const chars of ['=', '>', 'H', '\\', '(B', ')0', '#8', 'D ', 'c1']) {
    assert.deepEqual(esc(chars), {type: 'unknown', sequence: `\x1b${chars}`}, chars)
  }
})
