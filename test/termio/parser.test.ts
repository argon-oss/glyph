import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  createParser,
  defaultStyle,
  type Action,
  type TextStyle,
} from '../../src/termio/index.ts'

const ESC = '\x1b'
const BEL = '\x07'
const ST = `${ESC}\\`
const CSI = `${ESC}[`
const OSC = `${ESC}]`

function feedAll(chunks: readonly string[]): Action[] {
  const parser = createParser()
  return chunks.flatMap(chunk => parser.feed(chunk))
}

/**
 * Merge adjacent text actions that carry the same style so feeds with
 * different chunk boundaries compare equal: chunking may split a text run,
 * but must not change its order, style or bytes.
 */
function normalize(actions: readonly Action[]): Action[] {
  const out: Action[] = []
  for (const action of actions) {
    const last = out[out.length - 1]
    if (action.type === 'text' && last?.type === 'text' && last.style === action.style) {
      out[out.length - 1] = {...last, text: last.text + action.text}
    } else {
      out.push(action)
    }
  }
  return out
}

function assertStreaming(input: string, expected: readonly Action[]): void {
  assert.deepEqual(feedAll([input]), expected, 'whole input')
  assert.deepEqual(normalize(feedAll([...input])), normalize(expected), 'one char per chunk')
  for (let cut = 1; cut < input.length; cut++) {
    assert.deepEqual(
      normalize(feedAll([input.slice(0, cut), input.slice(cut)])),
      normalize(expected),
      `split at ${cut}`,
    )
  }
}

/** Exhaustive switch: adding an Action variant without handling it fails to compile here. */
function describeAction(action: Action): string {
  switch (action.type) {
    case 'text':
      return `text:${action.text}`
    case 'cursor':
      return `cursor:${action.direction}:${action.count}`
    case 'cursorPosition':
      return `cursorPosition:${action.row}:${action.col}`
    case 'cursorColumn':
      return `cursorColumn:${action.col}`
    case 'cursorRow':
      return `cursorRow:${action.row}`
    case 'cursorSave':
      return 'cursorSave'
    case 'cursorRestore':
      return 'cursorRestore'
    case 'cursorStyle':
      return `cursorStyle:${action.style}:${action.blinking}`
    case 'erase':
      return action.target === 'chars'
        ? `erase:chars:${action.count}`
        : action.target === 'scrollback'
          ? 'erase:scrollback'
          : `erase:${action.target}:${action.region}`
    case 'scroll':
      return `scroll:${action.direction}:${action.count}`
    case 'region':
      return `region:${action.top}:${action.bottom}`
    case 'mode':
      return `mode:${action.mode}:${action.enabled}`
    case 'sgr':
      return `sgr:${action.params}`
    case 'link':
      return `link:${action.params}:${action.uri}`
    case 'title':
      return `title:${action.kind}:${action.text}`
    case 'tabstatus':
      return `tabstatus:${JSON.stringify(action)}`
    case 'reset':
      return 'reset'
    case 'bell':
      return 'bell'
    case 'unknown':
      return `unknown:${action.sequence}`
  }
}

test('plain text is emitted in the default style', () => {
  const parser = createParser()
  const actions = parser.feed('hello')
  assert.deepEqual(actions, [{type: 'text', text: 'hello', style: defaultStyle()}])
})

test('text keeps embedded newlines, tabs, CR and other C0 controls', () => {
  const text = 'line1\nline2\tcol\r\x08end'
  assert.deepEqual(feedAll([text]), [{type: 'text', text, style: defaultStyle()}])
})

test('BEL splits text and emits a bell action', () => {
  assertStreaming(`ab${BEL}cd`, [
    {type: 'text', text: 'ab', style: defaultStyle()},
    {type: 'bell'},
    {type: 'text', text: 'cd', style: defaultStyle()},
  ])
  assert.deepEqual(feedAll([BEL]), [{type: 'bell'}])
  assert.deepEqual(feedAll([`a${BEL}${BEL}b`]), [
    {type: 'text', text: 'a', style: defaultStyle()},
    {type: 'bell'},
    {type: 'bell'},
    {type: 'text', text: 'b', style: defaultStyle()},
  ])
})

test('SGR updates the style, emits the sgr action, and later text carries the new style', () => {
  assertStreaming(`${CSI}31mred${CSI}0mplain`, [
    {type: 'sgr', params: '31'},
    {type: 'text', text: 'red', style: {...defaultStyle(), fg: {type: 'named', name: 'red'}}},
    {type: 'sgr', params: '0'},
    {type: 'text', text: 'plain', style: defaultStyle()},
  ])
})

test('parser.style reflects the current style and SGR accumulates', () => {
  const parser = createParser()
  parser.feed(`${CSI}1m`)
  parser.feed(`${CSI}38;2;10;20;30m`)
  const expected: TextStyle = {
    ...defaultStyle(),
    bold: true,
    fg: {type: 'rgb', r: 10, g: 20, b: 30},
  }
  assert.deepEqual(parser.style, expected)
  assert.deepEqual(parser.feed('x'), [{type: 'text', text: 'x', style: expected}])
})

test('text before and after a style change carries the style active for each run', () => {
  const actions = feedAll([`a${CSI}4:3;53mb${CSI}24mc`])
  assert.deepEqual(
    actions.map(a => (a.type === 'text' ? `${a.text}:${a.style.underline}:${a.style.overline}` : a.type)),
    ['a:none:false', 'sgr', 'b:curly:true', 'sgr', 'c:none:true'],
  )
})

test('reset() clears the style and any buffered partial sequence', () => {
  const parser = createParser()
  parser.feed(`${CSI}31m${CSI}1`)
  assert.equal(parser.style.fg.type, 'named')
  parser.reset()
  assert.deepEqual(parser.style, defaultStyle())
  // The partial 'CSI 1' was dropped by reset, so this is fresh text + sequence.
  assert.deepEqual(parser.feed('x'), [{type: 'text', text: 'x', style: defaultStyle()}])
})

test('feed() never throws for arbitrarily malformed input', () => {
  const inputs = [
    `${ESC}`,
    `${ESC}${ESC}`,
    `${CSI}`,
    `${CSI}?`,
    `${CSI};;;m`,
    `${OSC}`,
    `${ESC}P`,
    `${ESC}_`,
    `${ESC}^`,
    `${ESC}X`,
    `${ESC}[ 1;2 q`,
    '\u0000\u0001\u001f\u007f',
    `${CSI}999999999999999999999999999999A`,
  ]
  for (const input of inputs) {
    const parser = createParser()
    assert.doesNotThrow(() => parser.feed(input))
    assert.doesNotThrow(() => parser.feed(BEL))
  }
})

test('an unknown CSI sequence is surfaced as unknown and does not change style', () => {
  assertStreaming(`${CSI}5n`, [{type: 'unknown', sequence: `${CSI}5n`}])
  const parser = createParser()
  parser.feed(`${CSI}?1;2c`)
  assert.deepEqual(parser.style, defaultStyle())
})

test('DCS, APC, PM and SOS payloads are surfaced as one unknown action, BEL inside included', () => {
  for (const intro of ['P', '_', '^', 'X']) {
    const seq = `${ESC}${intro}payload${BEL}more${ST}`
    assertStreaming(seq, [{type: 'unknown', sequence: seq}])
  }
  // Unterminated DCS at chunk end emits nothing yet.
  const parser = createParser()
  assert.deepEqual(parser.feed(`${ESC}Pabc`), [])
  assert.deepEqual(parser.feed(ST), [{type: 'unknown', sequence: `${ESC}Pabc${ST}`}])
})

test('SS3 sequences are surfaced as unknown', () => {
  assertStreaming(`${ESC}OA`, [{type: 'unknown', sequence: `${ESC}OA`}])
})

test('unknown ESC sequences are surfaced with the full sequence', () => {
  assertStreaming(`${ESC}(B`, [{type: 'unknown', sequence: `${ESC}(B`}])
  assertStreaming(`${ESC}=`, [{type: 'unknown', sequence: `${ESC}=`}])
})

test('ESC c resets the style and emits reset', () => {
  const parser = createParser()
  parser.feed(`${CSI}1;31m`)
  assert.deepEqual(parser.feed(`${ESC}c`), [{type: 'reset'}])
  assert.deepEqual(parser.style, defaultStyle())
  assert.deepEqual(parser.feed('x'), [{type: 'text', text: 'x', style: defaultStyle()}])
})

test('ESC 7/8 and ESC D/M/E map to cursor actions', () => {
  assertStreaming(`${ESC}7${ESC}8${ESC}D${ESC}M${ESC}E`, [
    {type: 'cursorSave'},
    {type: 'cursorRestore'},
    {type: 'cursor', direction: 'down', count: 1},
    {type: 'cursor', direction: 'up', count: 1},
    {type: 'cursor', direction: 'nextLine', count: 1},
  ])
})

test('OSC 8 hyperlink open, text and close', () => {
  assertStreaming(`${OSC}8;id=1;https://example.com${ST}link${OSC}8;;${BEL}`, [
    {type: 'link', params: 'id=1', uri: 'https://example.com'},
    {type: 'text', text: 'link', style: defaultStyle()},
    {type: 'link', params: '', uri: ''},
  ])
})

test('OSC titles 0/1/2 are emitted for both terminators', () => {
  assertStreaming(`${OSC}0;both${BEL}`, [{type: 'title', kind: 'both', text: 'both'}])
  assertStreaming(`${OSC}1;icon${ST}`, [{type: 'title', kind: 'icon', text: 'icon'}])
  assertStreaming(`${OSC}2;win${BEL}`, [{type: 'title', kind: 'window', text: 'win'}])
})

test('OSC 21337 tab status parses through the parser', () => {
  assertStreaming(`${OSC}21337;status=busy${ST}`, [
    {type: 'tabstatus', status: 'busy'},
  ])
})

test('unknown OSC commands are surfaced with ESC ] prefix', () => {
  assertStreaming(`${OSC}52;c;YWJj${BEL}`, [{type: 'unknown', sequence: `${OSC}52;c;YWJj`}])
})

test('DEC private modes are emitted per parameter', () => {
  assertStreaming(`${CSI}?1049h${CSI}?25l${CSI}?1000;1006h`, [
    {type: 'mode', mode: 1049, enabled: true},
    {type: 'mode', mode: 25, enabled: false},
    {type: 'mode', mode: 1000, enabled: true},
    {type: 'mode', mode: 1006, enabled: true},
  ])
})

test('cursor visibility uses DEC mode 25 and DECSCUSR uses the space intermediate', () => {
  assertStreaming(`${CSI}?25l${CSI}?25h${CSI}4 q`, [
    {type: 'mode', mode: 25, enabled: false},
    {type: 'mode', mode: 25, enabled: true},
    {type: 'cursorStyle', style: 'underline', blinking: false},
  ])
})

test('erase and scroll family', () => {
  assertStreaming(`${CSI}2J${CSI}1K${CSI}3X${CSI}2S${CSI}T`, [
    {type: 'erase', target: 'display', region: 'all'},
    {type: 'erase', target: 'line', region: 'toStart'},
    {type: 'erase', target: 'chars', count: 3},
    {type: 'scroll', direction: 'up', count: 2},
    {type: 'scroll', direction: 'down', count: 1},
  ])
})

test('extra parameters on single-parameter CSI commands are ignored', () => {
  // The selector is the first parameter; the rest do not turn it into an unknown.
  assertStreaming(`${CSI}3;1J`, [{type: 'erase', target: 'scrollback'}])
})

test('scrollback erase and scroll region', () => {
  assertStreaming(`${CSI}3J${CSI}2;20r${CSI}r`, [
    {type: 'erase', target: 'scrollback'},
    {type: 'region', top: 2, bottom: 20},
    {type: 'region', top: 1, bottom: null},
  ])
})

test('cursor movement and positioning family', () => {
  assertStreaming(
    `${CSI}A${CSI}2B${CSI}3C${CSI}4D${CSI}E${CSI}F${CSI}10G${CSI}5;7H${CSI}9d${CSI}s${CSI}u`,
    [
      {type: 'cursor', direction: 'up', count: 1},
      {type: 'cursor', direction: 'down', count: 2},
      {type: 'cursor', direction: 'forward', count: 3},
      {type: 'cursor', direction: 'back', count: 4},
      {type: 'cursor', direction: 'nextLine', count: 1},
      {type: 'cursor', direction: 'prevLine', count: 1},
      {type: 'cursorColumn', col: 10},
      {type: 'cursorPosition', row: 5, col: 7},
      {type: 'cursorRow', row: 9},
      {type: 'cursorSave'},
      {type: 'cursorRestore'},
    ],
  )
})

test('a string interrupted by a non-ST ESC surfaces the unterminated string as unknown, then parses the new sequence', () => {
  assertStreaming(`${OSC}0;ab${ESC}x`, [
    {type: 'unknown', sequence: `${OSC}0;ab`},
    {type: 'unknown', sequence: `${ESC}x`},
  ])
})

test('a lone ESC at the end of a chunk is buffered until the next byte decides it', () => {
  const parser = createParser()
  assert.deepEqual(parser.feed(`${ESC}`), [])
  assert.deepEqual(parser.feed('[31m'), [{type: 'sgr', params: '31'}])
})

test('two parsers are independent', () => {
  const a = createParser()
  const b = createParser()
  a.feed(`${CSI}31m`)
  assert.deepEqual(b.style, defaultStyle())
  assert.deepEqual(b.feed('x'), [{type: 'text', text: 'x', style: defaultStyle()}])
})

test('golden: a realistic styled line produces the exact action sequence', () => {
  const input = `Hello ${CSI}1;38;2;255;128;0mworld${CSI}0m!${BEL}`
  assertStreaming(input, [
    {type: 'text', text: 'Hello ', style: defaultStyle()},
    {type: 'sgr', params: '1;38;2;255;128;0'},
    {
      type: 'text',
      text: 'world',
      style: {...defaultStyle(), bold: true, fg: {type: 'rgb', r: 255, g: 128, b: 0}},
    },
    {type: 'sgr', params: '0'},
    {type: 'text', text: '!', style: defaultStyle()},
    {type: 'bell'},
  ])
})

test('describeAction covers every Action variant exhaustively', () => {
  const samples: Action[] = [
    {type: 'text', text: 't', style: defaultStyle()},
    {type: 'cursor', direction: 'up', count: 1},
    {type: 'cursorPosition', row: 1, col: 2},
    {type: 'cursorColumn', col: 3},
    {type: 'cursorRow', row: 4},
    {type: 'cursorSave'},
    {type: 'cursorRestore'},
    {type: 'cursorStyle', style: 'bar', blinking: false},
    {type: 'erase', target: 'display', region: 'all'},
    {type: 'erase', target: 'line', region: 'toEnd'},
    {type: 'erase', target: 'scrollback'},
    {type: 'erase', target: 'chars', count: 2},
    {type: 'scroll', direction: 'down', count: 2},
    {type: 'region', top: 1, bottom: null},
    {type: 'mode', mode: 25, enabled: false},
    {type: 'sgr', params: '1'},
    {type: 'link', uri: 'u', params: ''},
    {type: 'title', kind: 'window', text: 't'},
    {type: 'tabstatus', status: 's'},
    {type: 'reset'},
    {type: 'bell'},
    {type: 'unknown', sequence: 'x'},
  ]
  const described = samples.map(describeAction)
  assert.equal(new Set(described.map(d => d.split(':')[0])).size, 19)
})
