import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createTokenizer, type Token} from '../../src/termio/tokenize.ts'

const ESC = '\x1b'
const BEL = '\x07'

function feedAll(chunks: readonly string[]): Token[] {
  const tokenizer = createTokenizer()
  return chunks.flatMap(chunk => tokenizer.feed(chunk))
}

/** Concatenate adjacent text tokens so feeds with different chunking compare equal. */
function mergeText(tokens: readonly Token[]): Token[] {
  const merged: Token[] = []
  for (const token of tokens) {
    const last = merged[merged.length - 1]
    if (token.type === 'text' && last?.type === 'text') {
      merged[merged.length - 1] = {type: 'text', value: last.value + token.value}
    } else {
      merged.push(token)
    }
  }
  return merged
}

function assertSplitInvariant(input: string, expected: readonly Token[]): void {
  const whole = feedAll([input])
  assert.deepEqual(whole, expected, 'whole input')
  assert.deepEqual(mergeText(feedAll([...input])), mergeText(expected), 'one char per chunk')
  for (let cut = 1; cut < input.length; cut++) {
    assert.deepEqual(
      mergeText(feedAll([input.slice(0, cut), input.slice(cut)])),
      mergeText(expected),
      `split at ${cut}`,
    )
  }
}

test('plain text is returned as one text token per feed', () => {
  const tokenizer = createTokenizer()
  assert.deepEqual(tokenizer.feed('hello'), [{type: 'text', value: 'hello'}])
  assert.deepEqual(tokenizer.feed(' world'), [{type: 'text', value: ' world'}])
  assert.equal(tokenizer.buffered(), '')
})

test('text around a sequence is split at the ESC', () => {
  assertSplitInvariant(`ab${ESC}[31mcd`, [
    {type: 'text', value: 'ab'},
    {type: 'sequence', value: `${ESC}[31m`},
    {type: 'text', value: 'cd'},
  ])
})

test('two-character ESC sequences are single sequence tokens', () => {
  for (const final of ['c', '7', '8', 'D', 'M', 'E', '=', '>']) {
    assert.deepEqual(feedAll([`${ESC}${final}`]), [{type: 'sequence', value: `${ESC}${final}`}])
  }
})

test('ESC with intermediates up to the final byte is one token', () => {
  assertSplitInvariant(`${ESC}(B`, [{type: 'sequence', value: `${ESC}(B`}])
  assertSplitInvariant(`${ESC}#8`, [{type: 'sequence', value: `${ESC}#8`}])
})

test('CSI sequences with params, private prefixes and intermediates are one token', () => {
  for (const body of ['[31m', '[1;2;3H', '[?25l', '[?2004h', '[>4;2m', '[38;2;1;2;3m', '[1 q', '[38:2::1:2:3m']) {
    assertSplitInvariant(`${ESC}${body}`, [{type: 'sequence', value: `${ESC}${body}`}])
  }
})

test('OSC sequences terminate at BEL or ST', () => {
  assertSplitInvariant(`${ESC}]0;title${BEL}`, [{type: 'sequence', value: `${ESC}]0;title${BEL}`}])
  assertSplitInvariant(`${ESC}]0;title${ESC}\\`, [{type: 'sequence', value: `${ESC}]0;title${ESC}\\`}])
  assert.deepEqual(feedAll([`${ESC}]0;a`, ESC, '\\']), [{type: 'sequence', value: `${ESC}]0;a${ESC}\\`}])
})

test('OSC payload may contain ESC that does not terminate it when followed by non-backslash', () => {
  // ESC followed by 'x' ends the unterminated OSC and opens ESC x.
  assert.deepEqual(feedAll([`${ESC}]0;ab${ESC}x`]), [
    {type: 'sequence', value: `${ESC}]0;ab`},
    {type: 'sequence', value: `${ESC}x`},
  ])
})

test('DCS, APC, PM and SOS are terminated by ST only and may contain BEL', () => {
  for (const intro of ['P', '_', '^', 'X']) {
    const seq = `${ESC}${intro}payload${BEL}more${ESC}\\`
    assertSplitInvariant(seq, [{type: 'sequence', value: seq}])
  }
})

test('SS3 sequences are single tokens', () => {
  assertSplitInvariant(`${ESC}OA`, [{type: 'sequence', value: `${ESC}OA`}])
})

test('incomplete sequences stay buffered across feeds and emit nothing', () => {
  const tokenizer = createTokenizer()
  assert.deepEqual(tokenizer.feed(`${ESC}[3`), [])
  assert.equal(tokenizer.buffered(), `${ESC}[3`)
  assert.deepEqual(tokenizer.feed('1'), [])
  assert.deepEqual(tokenizer.feed('m'), [{type: 'sequence', value: `${ESC}[31m`}])
  assert.equal(tokenizer.buffered(), '')
})

test('reset drops buffered state', () => {
  const tokenizer = createTokenizer()
  tokenizer.feed(`${ESC}]0;partial`)
  assert.notEqual(tokenizer.buffered(), '')
  tokenizer.reset()
  assert.equal(tokenizer.buffered(), '')
  assert.deepEqual(tokenizer.feed('plain'), [{type: 'text', value: 'plain'}])
})

test('a C0 control inside CSI aborts it; its bytes become text', () => {
  assertSplitInvariant(`${ESC}[3\n1m`, [
    {type: 'sequence', value: `${ESC}[3`},
    {type: 'text', value: '\n1m'},
  ])
})

test('ESC inside CSI cancels it and opens the next sequence', () => {
  assertSplitInvariant(`${ESC}[3${ESC}[31m`, [
    {type: 'sequence', value: `${ESC}[3`},
    {type: 'sequence', value: `${ESC}[31m`},
  ])
  assertSplitInvariant(`${ESC}${ESC}[0m`, [
    {type: 'sequence', value: ESC},
    {type: 'sequence', value: `${ESC}[0m`},
  ])
})

test('a parameter byte after a CSI intermediate is malformed', () => {
  assertSplitInvariant(`${ESC}[ 1q`, [
    {type: 'sequence', value: `${ESC}[ `},
    {type: 'text', value: '1q'},
  ])
})

test('a standalone ST is tokenized as the two-character ESC sequence ESC backslash', () => {
  assertSplitInvariant(`${ESC}\\`, [{type: 'sequence', value: `${ESC}\\`}])
})

test('an incomplete sequence at the end of a chunk is not emitted as text', () => {
  const tokenizer = createTokenizer()
  assert.deepEqual(tokenizer.feed(`a${ESC}]8;;http`), [{type: 'text', value: 'a'}])
  assert.equal(tokenizer.buffered(), `${ESC}]8;;http`)
  assert.deepEqual(tokenizer.feed('s://x'), [])
  assert.deepEqual(tokenizer.feed(BEL), [{type: 'sequence', value: `${ESC}]8;;https://x${BEL}`}])
})

test('non-ESC characters after a stray ESC are ground text when invalid', () => {
  // ESC followed by DEL (0x7f) is not a valid final: ESC is surfaced, DEL is text.
  assertSplitInvariant(`${ESC}\x7f`, [
    {type: 'sequence', value: ESC},
    {type: 'text', value: '\x7f'},
  ])
})

test('mergeText helper sanity: split feeds of the same text compare equal', () => {
  assert.deepEqual(mergeText(feedAll([...'abc'])), [{type: 'text', value: 'abc'}])
})
