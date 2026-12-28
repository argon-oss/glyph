import assert from 'node:assert/strict'
import test from 'node:test'
import {createInputParser, type KeyEvent, type MouseEvent, type PasteEvent, type TerminalResponse} from '../../src/input/index.ts'

function single(chunk: string) {
  const events = createInputParser().feed(chunk)
  assert.equal(events.length, 1)
  return events[0]!
}

function response(chunk: string): TerminalResponse {
  const event = single(chunk)
  assert.equal(event.type, 'response')
  return event.response
}

function mouse(chunk: string): MouseEvent {
  const event = single(chunk)
  assert.equal(event.type, 'mouse')
  return event as MouseEvent
}

function paste(chunk: string): PasteEvent {
  const event = single(chunk)
  assert.equal(event.type, 'paste')
  return event as PasteEvent
}

test('mouse: SGR press left, middle and right with 1-based to 0-based coordinates', () => {
  const left = mouse('\x1b[<0;1;1M')
  assert.deepEqual(left, {
    type: 'mouse', kind: 'press', button: 'left', wheel: null, x: 0, y: 0,
    modifiers: {ctrl: false, shift: false, meta: false, super: false},
  })
  assert.equal(mouse('\x1b[<1;11;6M').button, 'middle')
  assert.equal(mouse('\x1b[<2;11;6M').button, 'right')
  const right = mouse('\x1b[<2;11;6M')
  assert.equal(right.x, 10)
  assert.equal(right.y, 5)
})

test('mouse: release, drag with button, move with no button', () => {
  const release = mouse('\x1b[<0;4;3m')
  assert.equal(release.kind, 'release')
  assert.equal(release.button, 'left')
  assert.deepEqual([release.x, release.y], [3, 2])
  const drag = mouse('\x1b[<32;4;3M')
  assert.equal(drag.kind, 'drag')
  assert.equal(drag.button, 'left')
  const move = mouse('\x1b[<35;4;3M')
  assert.equal(move.kind, 'move')
  assert.equal(move.button, 'none')
})

test('mouse: wheel up, down, left and right', () => {
  for (const [code, expected] of [['64', 'up'], ['65', 'down'], ['66', 'left'], ['67', 'right']] as const) {
    const event = mouse(`\x1b[<${code};10;20M`)
    assert.equal(event.kind, 'wheel')
    assert.equal(event.wheel, expected)
    assert.equal(event.button, 'none')
    assert.deepEqual([event.x, event.y], [9, 19])
  }
})

test('mouse: shift, alt/meta and ctrl modifiers', () => {
  const shift = mouse('\x1b[<4;2;2M')
  assert.deepEqual(shift.modifiers, {ctrl: false, shift: true, meta: false, super: false})
  const alt = mouse('\x1b[<8;2;2M')
  assert.deepEqual(alt.modifiers, {ctrl: false, shift: false, meta: true, super: false})
  const ctrl = mouse('\x1b[<16;2;2M')
  assert.deepEqual(ctrl.modifiers, {ctrl: true, shift: false, meta: false, super: false})
  const all = mouse('\x1b[<28;2;2M')
  assert.deepEqual(all.modifiers, {ctrl: true, shift: true, meta: true, super: false})
  const wheelCtrl = mouse('\x1b[<80;2;2M')
  assert.equal(wheelCtrl.wheel, 'up')
  assert.equal(wheelCtrl.modifiers.ctrl, true)
})

test('paste: simple bracketed paste is one raw text event', () => {
  assert.deepEqual(paste('\x1b[200~hello world\x1b[201~'), {type: 'paste', text: 'hello world'})
})

test('paste: escape-looking content inside paste is never decoded', () => {
  const content = 'a\x1b[A\x1b[31m\x1b[200~b'
  assert.deepEqual(paste(`\x1b[200~${content}\x1b[201~`), {type: 'paste', text: content})
})

test('paste: unterminated paste at flush emits collected text', () => {
  const parser = createInputParser()
  assert.deepEqual(parser.feed('\x1b[200~first'), [])
  assert.deepEqual(parser.feed(' second'), [])
  assert.deepEqual(parser.flush(), [{type: 'paste', text: 'first second'}])
})

test('paste: stray terminator outside paste is an unknown response, not a paste', () => {
  assert.deepEqual(createInputParser().feed('\x1b[201~'), [
    {type: 'response', response: {type: 'unknown', sequence: '\x1b[201~'}},
  ])
  assert.deepEqual(paste('\x1b[200~real\x1b[201~'), {type: 'paste', text: 'real'})
})

test('responses: DECRPM, DA1, DA2, kitty flags, cursor position', () => {
  assert.deepEqual(response('\x1b[?2027;1$y'), {type: 'decrpm', mode: 2027, status: 1})
  assert.deepEqual(response('\x1b[?62;22;4c'), {type: 'da1', params: [62, 22, 4]})
  assert.deepEqual(response('\x1b[>0;95;0c'), {type: 'da2', params: [0, 95, 0]})
  assert.deepEqual(response('\x1b[?1u'), {type: 'kittyFlags', flags: 1})
  assert.deepEqual(response('\x1b[12;34R'), {type: 'cursorPosition', row: 12, column: 34})
  assert.deepEqual(response('\x1b[?12;34R'), {type: 'cursorPosition', row: 12, column: 34})
})

test('responses: CSI 1;5R through the parser is a ctrl F3 key, not a cursor report', () => {
  assert.deepEqual(createInputParser().feed('\x1b[1;5R'), [{
    type: 'key', text: null, name: 'f3',
    modifiers: {ctrl: true, shift: false, meta: false, super: false},
    eventType: 1, sequence: '\x1b[1;5R',
  }])
})

test('responses: OSC with BEL and ST terminators, XTVERSION, focus in/out', () => {
  assert.deepEqual(response('\x1b]10;rgb:ffff/0000/0000\x07'), {
    type: 'osc', code: 10, data: 'rgb:ffff/0000/0000',
  })
  assert.deepEqual(response('\x1b]11;rgb:0000/0000/0000\x1b\\'), {
    type: 'osc', code: 11, data: 'rgb:0000/0000/0000',
  })
  assert.deepEqual(response('\x1bP>|ghostty 1.2.0\x1b\\'), {type: 'xtversion', name: 'ghostty 1.2.0'})
  assert.deepEqual(response('\x1bP>|xterm.js(5.5.0)\x07'), {type: 'xtversion', name: 'xterm.js(5.5.0)'})
  assert.deepEqual(response('\x1b[I'), {type: 'focus', focused: true})
  assert.deepEqual(response('\x1b[O'), {type: 'focus', focused: false})
})

test('responses: OSC code beyond the safe integer range is unknown', () => {
  const sequence = '\x1b]' + '9'.repeat(400) + ';x\x07'
  assert.deepEqual(response(sequence), {type: 'unknown', sequence})
})

test('responses: CSI O is focus out, not SS3', () => {
  const event = single('\x1b[O')
  assert.equal(event.type, 'response')
  assert.deepEqual(event, {type: 'response', response: {type: 'focus', focused: false}})
  const ss3 = single('\x1bOP')
  assert.equal(ss3.type, 'key')
  assert.equal((ss3 as KeyEvent).name, 'f1')
})
