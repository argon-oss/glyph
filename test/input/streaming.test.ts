import assert from 'node:assert/strict'
import test from 'node:test'
import {createInputParser, type InputEvent} from '../../src/input/index.ts'

const MIXED = [
  'a',
  '\x1b[A',
  '\x1b[200~inner\x1b[A\x1b[201~',
  '\x1b]11;rgb:0000/0000/0000\x07',
  '\x1b[<0;12;34M',
  '\x1b[97;5:1;65u',
].join('')

function decode(chunks: readonly string[]): InputEvent[] {
  const parser = createInputParser()
  const events: InputEvent[] = []
  for (const chunk of chunks) events.push(...parser.feed(chunk))
  events.push(...parser.flush())
  return events
}

test('streaming: whole input equals every single split', () => {
  const expected = decode([MIXED])
  for (let cut = 0; cut <= MIXED.length; cut++) {
    assert.deepEqual(decode([MIXED.slice(0, cut), MIXED.slice(cut)]), expected, `cut ${cut}`)
  }
})

test('streaming: whole input equals every second split', () => {
  const expected = decode([MIXED])
  for (let first = 0; first <= MIXED.length; first++) {
    for (let second = first; second <= MIXED.length; second++) {
      assert.deepEqual(
        decode([MIXED.slice(0, first), MIXED.slice(first, second), MIXED.slice(second)]),
        expected,
        `cuts ${first},${second}`,
      )
    }
  }
})

test('streaming: byte-wise Uint8Array feeding preserves multibyte UTF-8', () => {
  const bytes = new TextEncoder().encode('éпривет\x1b[A')
  const parser = createInputParser()
  const events: InputEvent[] = []
  for (const byte of bytes) events.push(...parser.feed(new Uint8Array([byte])))
  events.push(...parser.flush())
  assert.deepEqual(
    events.map(e => e.type === 'key' ? e.text ?? e.name : null),
    [...'éпривет', 'up'],
  )
  const unexpected = parser.feed(new Uint8Array([0xc3]))
  assert.deepEqual(unexpected, [])
  assert.deepEqual(parser.flush(), [])
})

test('streaming: reset clears partial escape, paste and decoder state', () => {
  const parser = createInputParser()
  assert.deepEqual(parser.feed('\x1b[1'), [])
  parser.reset()
  assert.deepEqual(parser.flush(), [])
  assert.deepEqual(parser.feed('A').map(e => e.type === 'key' ? e.text : null), ['A'])

  assert.deepEqual(parser.feed('\x1b[200~partial'), [])
  parser.reset()
  assert.deepEqual(parser.flush(), [])
  assert.deepEqual(parser.feed('\x1b]10;rgb:1/2/3\x07'), [
    {type: 'response', response: {type: 'osc', code: 10, data: 'rgb:1/2/3'}},
  ])

  assert.deepEqual(parser.feed(new Uint8Array([0xd0])), [])
  parser.reset()
  assert.deepEqual(parser.flush(), [])
  assert.deepEqual(parser.feed('a').map(e => e.type === 'key' ? e.text : null), ['a'])
})

const ST_MIXED = [
  'a😀',
  '\x1b]10;red\x07',
  '\x1b]11;blue\x1b\\',
  '\x1bP>|term\x1b\\',
  '\x1b[A',
  '\x1bOP',
  '\x1b[200~p😀x\x1b[A\x1b[201~',
  '\x1b😀',
  'z',
].join('')

test('streaming: mixed OSC/DCS/CSI/SS3/paste/astral stream equals every split', () => {
  const expected = decode([ST_MIXED])
  for (let cut = 0; cut <= ST_MIXED.length; cut++) {
    assert.deepEqual(decode([ST_MIXED.slice(0, cut), ST_MIXED.slice(cut)]), expected, `cut ${cut}`)
  }
})

test('streaming: OSC ST split after ESC keeps the exact scanner state', () => {
  const whole = decode(['\x1b]10;red\x1b\\X'])
  assert.deepEqual(whole, [
    {type: 'response', response: {type: 'osc', code: 10, data: 'red'}},
    {type: 'key', text: 'X', name: null, modifiers: {ctrl: false, shift: false, meta: false, super: false}, eventType: 1, sequence: 'X'},
  ])
  assert.deepEqual(decode(['\x1b]10;red\x1b', '\\X']), whole)
  assert.deepEqual(decode(['\x1b]10;red\x1b', '\x1b[A']), decode(['\x1b]10;red\x1b\x1b[A']))
  const beforeCsi = decode(['\x1b]10;red\x1b', '\x1b[A'])
  assert.equal(beforeCsi[beforeCsi.length - 1]?.type, 'key')
  const last = beforeCsi[beforeCsi.length - 1]
  assert.equal(last?.type === 'key' ? last.name : null, 'up')
})

test('streaming: DCS ST split after ESC keeps the exact scanner state', () => {
  const whole = decode(['\x1bP>|ghostty\x1b\\X'])
  assert.deepEqual(whole, [
    {type: 'response', response: {type: 'xtversion', name: 'ghostty'}},
    {type: 'key', text: 'X', name: null, modifiers: {ctrl: false, shift: false, meta: false, super: false}, eventType: 1, sequence: 'X'},
  ])
  assert.deepEqual(decode(['\x1bP>|ghostty\x1b', '\\X']), whole)
})

test('streaming: astral characters survive every string split and byte split', () => {
  const input = 'a😀b\x1b😀é'
  const expected = decode([input])
  for (let cut = 0; cut <= input.length; cut++) {
    assert.deepEqual(decode([input.slice(0, cut), input.slice(cut)]), expected, `cut ${cut}`)
  }
  const parser = createInputParser()
  const events: InputEvent[] = []
  for (const byte of new TextEncoder().encode(input)) events.push(...parser.feed(new Uint8Array([byte])))
  events.push(...parser.flush())
  assert.deepEqual(events, expected)
})

test('streaming: split surrogate pair rejoins and lone surrogate at flush yields nothing', () => {
  const parser = createInputParser()
  const events: InputEvent[] = []
  events.push(...parser.feed('a\ud83d'))
  events.push(...parser.feed('\ude00b'))
  events.push(...parser.flush())
  assert.deepEqual(events, decode(['a😀b']))
  const lone = createInputParser()
  assert.deepEqual(lone.feed('a\ud83d').map(e => e.type === 'key' ? e.text : null), ['a'])
  assert.deepEqual(lone.flush(), [])
})

test('streaming: paste terminator split across chunks stays raw', () => {
  const events = decode(['\x1b[200~x\x1b[2', '01~y'])
  assert.deepEqual(events, [
    {type: 'paste', text: 'x'},
    {type: 'key', text: 'y', name: null, modifiers: {ctrl: false, shift: false, meta: false, super: false}, eventType: 1, sequence: 'y'},
  ])
})

test('streaming: pending is true while a sequence, paste, or UTF-8 tail is held and false when complete', () => {
  const parser = createInputParser()
  assert.equal(parser.pending, false)
  parser.feed('a')
  assert.equal(parser.pending, false)
  parser.feed('\x1b')
  assert.equal(parser.pending, true, 'lone ESC')
  parser.feed('[A')
  assert.equal(parser.pending, false, 'completed Up')
  parser.feed('\x1b[1')
  assert.equal(parser.pending, true, 'partial CSI')
  parser.flush()
  assert.equal(parser.pending, false, 'after flush')
  parser.feed('\x1b[A')
  assert.equal(parser.pending, false, 'full sequence')
  parser.feed('\x1b[200~')
  assert.equal(parser.pending, true, 'paste open')
  parser.feed('inner')
  assert.equal(parser.pending, true, 'paste still open')
  parser.feed('\x1b[201~')
  assert.equal(parser.pending, false, 'paste closed')
  parser.feed(new Uint8Array([0xc3]))
  assert.equal(parser.pending, true, 'split UTF-8')
  parser.feed(new Uint8Array([0xa9]))
  assert.equal(parser.pending, false, 'UTF-8 completed')
  parser.feed('\x1b')
  assert.equal(parser.pending, true, 'lone ESC before reset')
  parser.reset()
  assert.equal(parser.pending, false, 'after reset')
})

test('streaming: pending tracks every byte of split multi-byte UTF-8 and clears on invalid bytes', () => {
  for (const text of ['é', '€', '😀']) {
    const parser = createInputParser()
    const bytes = new TextEncoder().encode(text)
    for (let index = 0; index < bytes.length; index++) {
      parser.feed(bytes.subarray(index, index + 1))
      assert.equal(parser.pending, index < bytes.length - 1, `${text} byte ${index}`)
    }
  }
  const invalid = createInputParser()
  invalid.feed(new Uint8Array([0xff]))
  assert.equal(invalid.pending, false, 'invalid byte is not held')
  invalid.feed(new Uint8Array([0xc3]))
  assert.equal(invalid.pending, true, 'lead byte held')
  invalid.feed(new Uint8Array([0x28]))
  assert.equal(invalid.pending, false, 'invalid continuation releases the lead byte')
  invalid.feed(new Uint8Array([0xe2, 0xc3]))
  assert.equal(invalid.pending, true, 'held lead byte after a rejected sequence')
  invalid.feed(new Uint8Array([0xa9]))
  assert.equal(invalid.pending, false, 'replacement lead completes')
  invalid.feed(new Uint8Array([0xed, 0xa0]))
  assert.equal(invalid.pending, false, 'surrogate range is rejected, not held')
  invalid.reset()
  assert.equal(invalid.pending, false)
})
