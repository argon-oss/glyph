import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseCsi} from '../../src/termio/csi.ts'
import type {Action} from '../../src/termio/index.ts'

const CSI = '\x1b['

function csi(body: string): Action[] {
  return parseCsi(`${CSI}${body}`)
}

function one(body: string): Action {
  const actions = csi(body)
  assert.equal(actions.length, 1, `expected one action for CSI ${JSON.stringify(body)}`)
  const action = actions[0]
  assert.ok(action !== undefined)
  return action
}

test('CUx cursor movements default to one and honour explicit counts', () => {
  assert.deepEqual(csi('A'), [{type: 'cursor', direction: 'up', count: 1}])
  assert.deepEqual(csi('2A'), [{type: 'cursor', direction: 'up', count: 2}])
  assert.deepEqual(csi('0A'), [{type: 'cursor', direction: 'up', count: 1}])
  assert.deepEqual(csi('B'), [{type: 'cursor', direction: 'down', count: 1}])
  assert.deepEqual(csi('3B'), [{type: 'cursor', direction: 'down', count: 3}])
  assert.deepEqual(csi('C'), [{type: 'cursor', direction: 'forward', count: 1}])
  assert.deepEqual(csi('4C'), [{type: 'cursor', direction: 'forward', count: 4}])
  assert.deepEqual(csi('D'), [{type: 'cursor', direction: 'back', count: 1}])
  assert.deepEqual(csi('5D'), [{type: 'cursor', direction: 'back', count: 5}])
})

test('CNL and CPL move to the next/previous line relative to the cursor', () => {
  assert.deepEqual(csi('E'), [{type: 'cursor', direction: 'nextLine', count: 1}])
  assert.deepEqual(csi('2E'), [{type: 'cursor', direction: 'nextLine', count: 2}])
  assert.deepEqual(csi('F'), [{type: 'cursor', direction: 'prevLine', count: 1}])
  assert.deepEqual(csi('3F'), [{type: 'cursor', direction: 'prevLine', count: 3}])
})

test('CHA, VPA and CUP/HVP position the cursor with 1-based defaults', () => {
  assert.deepEqual(csi('G'), [{type: 'cursorColumn', col: 1}])
  assert.deepEqual(csi('10G'), [{type: 'cursorColumn', col: 10}])
  assert.deepEqual(csi('d'), [{type: 'cursorRow', row: 1}])
  assert.deepEqual(csi('7d'), [{type: 'cursorRow', row: 7}])
  assert.deepEqual(csi('H'), [{type: 'cursorPosition', row: 1, col: 1}])
  assert.deepEqual(csi(';5H'), [{type: 'cursorPosition', row: 1, col: 5}])
  assert.deepEqual(csi('3;H'), [{type: 'cursorPosition', row: 3, col: 1}])
  assert.deepEqual(csi('12;34H'), [{type: 'cursorPosition', row: 12, col: 34}])
  assert.deepEqual(csi('4;9f'), [{type: 'cursorPosition', row: 4, col: 9}])
})

test('subparameters after a colon do not change a CSI numeric parameter', () => {
  assert.deepEqual(csi('3:1H'), [{type: 'cursorPosition', row: 3, col: 1}])
})

test('ED regions 0/1/2 and scrollback 3', () => {
  assert.deepEqual(csi('J'), [{type: 'erase', target: 'display', region: 'toEnd'}])
  assert.deepEqual(csi('0J'), [{type: 'erase', target: 'display', region: 'toEnd'}])
  assert.deepEqual(csi('1J'), [{type: 'erase', target: 'display', region: 'toStart'}])
  assert.deepEqual(csi('2J'), [{type: 'erase', target: 'display', region: 'all'}])
  assert.deepEqual(csi('3J'), [{type: 'erase', target: 'scrollback'}])
})

test('EL regions 0/1/2', () => {
  assert.deepEqual(csi('K'), [{type: 'erase', target: 'line', region: 'toEnd'}])
  assert.deepEqual(csi('1K'), [{type: 'erase', target: 'line', region: 'toStart'}])
  assert.deepEqual(csi('2K'), [{type: 'erase', target: 'line', region: 'all'}])
})

test('ECH erases a default of one character', () => {
  assert.deepEqual(csi('X'), [{type: 'erase', target: 'chars', count: 1}])
  assert.deepEqual(csi('5X'), [{type: 'erase', target: 'chars', count: 5}])
})

test('ED/EL with an undefined selector is an unknown sequence, not a silent erase', () => {
  assert.deepEqual(csi('4J'), [{type: 'unknown', sequence: `${CSI}4J`}])
  assert.deepEqual(csi('9K'), [{type: 'unknown', sequence: `${CSI}9K`}])
})

test('SU/SD scroll up/down by a default of one line', () => {
  assert.deepEqual(csi('S'), [{type: 'scroll', direction: 'up', count: 1}])
  assert.deepEqual(csi('3S'), [{type: 'scroll', direction: 'up', count: 3}])
  assert.deepEqual(csi('T'), [{type: 'scroll', direction: 'down', count: 1}])
  assert.deepEqual(csi('2T'), [{type: 'scroll', direction: 'down', count: 2}])
})

test('DECSTBM sets a 1-based region and reports an omitted bottom as null', () => {
  assert.deepEqual(csi('r'), [{type: 'region', top: 1, bottom: null}])
  assert.deepEqual(csi('2;24r'), [{type: 'region', top: 2, bottom: 24}])
  assert.deepEqual(csi('5r'), [{type: 'region', top: 5, bottom: null}])
  assert.deepEqual(csi('5;0r'), [{type: 'region', top: 5, bottom: null}])
})

test('cursor save/restore via CSI s/u', () => {
  assert.deepEqual(csi('s'), [{type: 'cursorSave'}])
  assert.deepEqual(csi('u'), [{type: 'cursorRestore'}])
})

test('SGR keeps its raw parameter string including colons', () => {
  assert.deepEqual(csi('m'), [{type: 'sgr', params: ''}])
  assert.deepEqual(csi('1;38:2::1:2:3;4:3m'), [{type: 'sgr', params: '1;38:2::1:2:3;4:3'}])
})

test('DEC private mode set/reset yields one mode action per parameter', () => {
  assert.deepEqual(csi('?25l'), [{type: 'mode', mode: 25, enabled: false}])
  assert.deepEqual(csi('?25h'), [{type: 'mode', mode: 25, enabled: true}])
  assert.deepEqual(csi('?1049h'), [{type: 'mode', mode: 1049, enabled: true}])
  assert.deepEqual(csi('?1000;1002;1006h'), [
    {type: 'mode', mode: 1000, enabled: true},
    {type: 'mode', mode: 1002, enabled: true},
    {type: 'mode', mode: 1006, enabled: true},
  ])
  assert.deepEqual(csi('?2004l'), [{type: 'mode', mode: 2004, enabled: false}])
})

test('private mode sequence with no usable mode is unknown', () => {
  assert.deepEqual(csi('?h'), [{type: 'unknown', sequence: `${CSI}?h`}])
})

test('non-private SM/RM is unknown (not a DEC mode)', () => {
  assert.deepEqual(csi('4h'), [{type: 'unknown', sequence: `${CSI}4h`}])
  assert.deepEqual(csi('20l'), [{type: 'unknown', sequence: `${CSI}20l`}])
})

test('DECSCUSR maps the seven cursor shape parameters', () => {
  assert.deepEqual(csi(' q'), [{type: 'cursorStyle', style: 'block', blinking: true}])
  assert.deepEqual(csi('0 q'), [{type: 'cursorStyle', style: 'block', blinking: true}])
  assert.deepEqual(csi('1 q'), [{type: 'cursorStyle', style: 'block', blinking: true}])
  assert.deepEqual(csi('2 q'), [{type: 'cursorStyle', style: 'block', blinking: false}])
  assert.deepEqual(csi('3 q'), [{type: 'cursorStyle', style: 'underline', blinking: true}])
  assert.deepEqual(csi('4 q'), [{type: 'cursorStyle', style: 'underline', blinking: false}])
  assert.deepEqual(csi('5 q'), [{type: 'cursorStyle', style: 'bar', blinking: true}])
  assert.deepEqual(csi('6 q'), [{type: 'cursorStyle', style: 'bar', blinking: false}])
  assert.deepEqual(csi('9 q'), [{type: 'cursorStyle', style: 'block', blinking: true}])
})

test('unrecognised finals, private prefixes and intermediates are unknown with the raw sequence', () => {
  for (const body of ['5n', '>c', '?1;2c', '>4;2m', '<u', '1;2~', '6n', '1$q']) {
    assert.deepEqual(csi(body), [{type: 'unknown', sequence: `${CSI}${body}`}], body)
  }
})

test('malformed numeric parameters fall back to defaults, never throw', () => {
  assert.deepEqual(one(';5H'), {type: 'cursorPosition', row: 1, col: 5})
  assert.deepEqual(one('2;H'), {type: 'cursorPosition', row: 2, col: 1})
  // Non-digit parameter bytes ('<' is a private marker here, not a number).
  assert.deepEqual(csi('?=1h'), [{type: 'unknown', sequence: `${CSI}?=1h`}])
})

test('every CSI input yields at least one action', () => {
  for (const body of ['A', 'm', '?25h', '?h', 'zzz', '5n', '1 q', '', 'rr']) {
    assert.ok(csi(body).length >= 1, body)
  }
})
