import assert from 'node:assert/strict'
import test from 'node:test'
import {createInputParser, type InputEvent, type KeyEvent} from '../../src/input/index.ts'

function keyEvent(chunk: string): KeyEvent {
  const events = createInputParser().feed(chunk)
  assert.equal(events.length, 1)
  const event = events[0]
  assert.equal(event?.type, 'key')
  return event as KeyEvent
}

test('legacy: printable ASCII and UTF-8 characters produce text', () => {
  assert.deepEqual(keyEvent('a'), {
    type: 'key', text: 'a', name: null,
    modifiers: {ctrl: false, shift: false, meta: false, super: false},
    eventType: 1, sequence: 'a',
  })
  assert.equal(keyEvent('3').text, '3')
  assert.equal(keyEvent(' ').text, ' ')
  assert.equal(keyEvent(' ').name, null)
  const events = createInputParser().feed('éпривет')
  assert.deepEqual(events.map(e => e.type === 'key' ? e.text : null), [...'éпривет'])
})

test('legacy: control bytes map to named keys and ctrl letters', () => {
  assert.equal(keyEvent('\r').name, 'return')
  assert.equal(keyEvent('\n').name, 'return')
  assert.equal(keyEvent('\t').name, 'tab')
  assert.equal(keyEvent('\x7f').name, 'backspace')
  assert.equal(keyEvent('\x08').name, 'backspace')
  const ctrlA = keyEvent('\x01')
  assert.equal(ctrlA.text, 'a')
  assert.equal(ctrlA.modifiers.ctrl, true)
  assert.equal(keyEvent('\x1a').text, 'z')
  const ctrlSpace = keyEvent('\x00')
  assert.equal(ctrlSpace.name, 'space')
  assert.equal(ctrlSpace.text, null)
  assert.equal(ctrlSpace.modifiers.ctrl, true)
  for (const [byte, ch] of [['\x1c', '\\'], ['\x1d', ']'], ['\x1e', '^'], ['\x1f', '_']] as const) {
    const event = keyEvent(byte)
    assert.equal(event.text, ch)
    assert.equal(event.modifiers.ctrl, true)
  }
})

test('legacy: escape resolves on flush, never immediately', () => {
  const parser = createInputParser()
  assert.deepEqual(parser.feed('\x1b'), [])
  assert.deepEqual(parser.flush(), [{
    type: 'key', text: null, name: 'escape',
    modifiers: {ctrl: false, shift: false, meta: false, super: false},
    eventType: 1, sequence: '\x1b',
  }])
})

test('legacy: CSI and SS3 arrows, home, end, insert, delete, page keys and F1-F12', () => {
  const expected: Record<string, string> = {
    '\x1b[A': 'up', '\x1b[B': 'down', '\x1b[C': 'right', '\x1b[D': 'left',
    '\x1b[H': 'home', '\x1b[F': 'end', '\x1bOH': 'home', '\x1bOF': 'end',
    '\x1bOA': 'up', '\x1bOB': 'down', '\x1bOC': 'right', '\x1bOD': 'left',
    '\x1bOP': 'f1', '\x1bOQ': 'f2', '\x1bOR': 'f3', '\x1bOS': 'f4',
    '\x1b[1~': 'home', '\x1b[7~': 'home', '\x1b[4~': 'end', '\x1b[8~': 'end',
    '\x1b[2~': 'insert', '\x1b[3~': 'delete', '\x1b[5~': 'pageup', '\x1b[6~': 'pagedown',
    '\x1b[11~': 'f1', '\x1b[12~': 'f2', '\x1b[13~': 'f3', '\x1b[14~': 'f4', '\x1b[15~': 'f5',
    '\x1b[17~': 'f6', '\x1b[18~': 'f7', '\x1b[19~': 'f8', '\x1b[20~': 'f9', '\x1b[21~': 'f10',
    '\x1b[23~': 'f11', '\x1b[24~': 'f12',
  }
  for (const [sequence, name] of Object.entries(expected)) {
    const event = keyEvent(sequence)
    assert.equal(event.name, name, sequence)
    assert.equal(event.text, null, sequence)
    assert.equal(event.sequence, sequence)
  }
})

test('legacy: modified arrows and tilde keys decode xterm modifier bits', () => {
  const ctrlRight = keyEvent('\x1b[1;5C')
  assert.equal(ctrlRight.name, 'right')
  assert.equal(ctrlRight.modifiers.ctrl, true)
  assert.equal(ctrlRight.modifiers.shift, false)
  const shiftUp = keyEvent('\x1b[1;2A')
  assert.equal(shiftUp.name, 'up')
  assert.equal(shiftUp.modifiers.shift, true)
  const altCtrlHome = keyEvent('\x1b[1;7H')
  assert.deepEqual(altCtrlHome.modifiers, {ctrl: true, shift: false, meta: true, super: false})
  const shiftDelete = keyEvent('\x1b[3;2~')
  assert.equal(shiftDelete.name, 'delete')
  assert.equal(shiftDelete.modifiers.shift, true)
  const superF5 = keyEvent('\x1b[15;9~')
  assert.equal(superF5.modifiers.super, true)
})

test('legacy: CSI 1;m P/Q/R/S decode modified F1-F4 and CSI Z is shift+tab', () => {
  const expected: Record<string, string> = {
    '\x1b[1;5P': 'f1', '\x1b[1;5Q': 'f2', '\x1b[1;5R': 'f3', '\x1b[1;5S': 'f4',
  }
  for (const [sequence, name] of Object.entries(expected)) {
    const event = keyEvent(sequence)
    assert.equal(event.name, name, sequence)
    assert.equal(event.text, null, sequence)
    assert.equal(event.modifiers.ctrl, true, sequence)
    assert.equal(event.sequence, sequence)
  }
  const shiftF3 = keyEvent('\x1b[1;2R')
  assert.equal(shiftF3.name, 'f3')
  assert.equal(shiftF3.modifiers.shift, true)
  assert.deepEqual(keyEvent('\x1b[Z'), {
    type: 'key', text: null, name: 'tab',
    modifiers: {ctrl: false, shift: true, meta: false, super: false},
    eventType: 1, sequence: '\x1b[Z',
  })
})

test('legacy: alt+char sets meta and ESC ESC yields escape then escape', () => {
  const altA = keyEvent('\x1ba')
  assert.equal(altA.text, 'a')
  assert.equal(altA.modifiers.meta, true)
  const altBackspace = keyEvent('\x1b\x7f')
  assert.equal(altBackspace.name, 'backspace')
  assert.equal(altBackspace.modifiers.meta, true)
  const parser = createInputParser()
  assert.deepEqual(parser.feed('\x1b\x1b').map(e => e.type === 'key' ? e.name : null), ['escape'])
  assert.deepEqual(parser.flush(), [])
})

test('legacy: alt plus astral character is one key with the exact sequence', () => {
  assert.deepEqual(keyEvent('\x1b😀'), {
    type: 'key', text: '😀', name: null,
    modifiers: {ctrl: false, shift: false, meta: true, super: false},
    eventType: 1, sequence: '\x1b😀',
  })
})

test('legacy: unrecognized escape sequence surfaces as unknown response', () => {
  const events = createInputParser().feed('\x1b[999~')
  assert.deepEqual(events, [{type: 'response', response: {type: 'unknown', sequence: '\x1b[999~'}}])
})

test('legacy: lone ESC followed by [ split across chunks', () => {
  const parser = createInputParser()
  assert.deepEqual(parser.feed('\x1b'), [])
  assert.deepEqual(parser.feed('['), [])
  assert.deepEqual(parser.feed('A').map(e => e.type === 'key' ? e.name : null), ['up'])
})

test('kitty: plain letter with text-as-codepoints and modifiers', () => {
  const a = keyEvent('\x1b[97;1u')
  assert.equal(a.text, 'a')
  assert.equal(a.name, null)
  assert.equal(a.eventType, 1)
  assert.deepEqual(a.modifiers, {ctrl: false, shift: false, meta: false, super: false})
  const shiftA = keyEvent('\x1b[97;2:2u')
  assert.equal(shiftA.text, 'a')
  assert.equal(shiftA.modifiers.shift, true)
  assert.equal(shiftA.eventType, 2)
  const shiftedText = keyEvent('\x1b[97;2:1;65u')
  assert.equal(shiftedText.text, 'A')
  assert.equal(shiftedText.modifiers.shift, true)
  assert.equal(shiftedText.eventType, 1)
  const ctrlAlt = keyEvent('\x1b[99;7:1;3u')
  assert.equal(ctrlAlt.text, '\x03')
  assert.deepEqual(ctrlAlt.modifiers, {ctrl: true, shift: false, meta: true, super: false})
  const bareText = keyEvent('\x1b[97;2;65u')
  assert.equal(bareText.text, 'A')
  assert.equal(bareText.modifiers.shift, true)
  assert.equal(bareText.name, null)
  const alternateCode = keyEvent('\x1b[97:65;2u')
  assert.equal(alternateCode.text, 'a')
  assert.equal(alternateCode.modifiers.shift, true)
  const ctrlMetaText = keyEvent('\x1b[99;7;3u')
  assert.equal(ctrlMetaText.text, '\x03')
  assert.deepEqual(ctrlMetaText.modifiers, {ctrl: true, shift: false, meta: true, super: false})
  const superA = keyEvent('\x1b[97;9u')
  assert.equal(superA.modifiers.super, true)
  const metaA = keyEvent('\x1b[97;33u')
  assert.equal(metaA.modifiers.meta, true)
})

test('kitty: event types press, repeat and release', () => {
  assert.equal(keyEvent('\x1b[97;1:1u').eventType, 1)
  assert.equal(keyEvent('\x1b[97;1:2u').eventType, 2)
  assert.equal(keyEvent('\x1b[97;1:3u').eventType, 3)
})

test('kitty: functional key codes, extra names and unsupported codes', () => {
  const mapping: Record<string, string> = {
    '57344': 'escape', '57345': 'return', '57346': 'tab', '57347': 'backspace',
    '57348': 'insert', '57349': 'delete', '57350': 'left', '57351': 'right',
    '57352': 'up', '57353': 'down', '57354': 'pageup', '57355': 'pagedown',
    '57356': 'home', '57357': 'end', '57358': 'capslock', '57360': 'numlock',
    '57361': 'printscreen', '57362': 'pause', '57363': 'menu',
    '57364': 'f1', '57365': 'f2', '57366': 'f3', '57367': 'f4',
    '57368': 'f5', '57369': 'f6', '57370': 'f7', '57371': 'f8',
    '57372': 'f9', '57373': 'f10', '57374': 'f11', '57375': 'f12',
    '57376': 'f13', '57377': 'f14', '57378': 'f15', '57379': 'f16',
    '57380': 'f17', '57381': 'f18', '57382': 'f19', '57383': 'f20',
    '57384': 'f21', '57385': 'f22', '57386': 'f23', '57387': 'f24',
    '13': 'return', '27': 'escape', '9': 'tab',
    '127': 'backspace',
  }
  for (const [code, name] of Object.entries(mapping)) {
    const event = keyEvent(`\x1b[${code}u`)
    assert.equal(event.name, name, code)
    assert.equal(event.text, null, code)
  }
  assert.equal(keyEvent('\x1b[32u').text, ' ')
  assert.equal(keyEvent('\x1b[32u').name, null)
  for (const code of ['57359', '57388', '57413']) {
    const events = createInputParser().feed(`\x1b[${code}u`)
    assert.deepEqual(events, [{type: 'response', response: {type: 'unknown', sequence: `\x1b[${code}u`}}])
  }
})

test('kitty: surrogate and out-of-range code points are unknown, never thrown', () => {
  for (const sequence of [
    '\x1b[97;1;55296u',
    '\x1b[1114112u',
    '\x1b[55296u',
    '\x1b[97;1;1114112u',
    '\x1b[27;5;55296~',
  ]) {
    assert.deepEqual(createInputParser().feed(sequence), [
      {type: 'response', response: {type: 'unknown', sequence}},
    ], sequence)
  }
})

test('xterm: modifyOtherKeys decodes modifiers and key code', () => {
  const shiftEnter = keyEvent('\x1b[27;2;13~')
  assert.equal(shiftEnter.name, 'return')
  assert.equal(shiftEnter.modifiers.shift, true)
  const ctrlA = keyEvent('\x1b[27;5;97~')
  assert.equal(ctrlA.text, 'a')
  assert.equal(ctrlA.modifiers.ctrl, true)
})

test('key events always carry either text or name', () => {
  const events: InputEvent[] = createInputParser().feed('a\x1b[A\x1b[97;1u\x1b[999~')
  for (const event of events) {
    if (event.type === 'key') {
      assert.ok(event.text !== null || event.name !== null)
      assert.ok(!(event.text !== null && event.name !== null))
    }
  }
})
