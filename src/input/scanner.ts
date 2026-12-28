/**
 * Escape sequence boundary scanner for the input stream.
 *
 * Invariant: a token is either a complete escape sequence (starting with ESC)
 * or a run of plain text. An incomplete sequence at the end of the buffer is
 * retained as `pending` together with the exact scanner state it ended in
 * and replayed on the next feed, so no chunk boundary can split a sequence
 * into misparsed text. Iteration is by Unicode code point: a trailing lone
 * high surrogate (half of a code point split across string chunks) is held
 * in `pending` in the state it was reached in, never consumed.
 */

export type Token = {readonly kind: 'text'; readonly value: string} | {readonly kind: 'sequence'; readonly value: string}

export type Scan = {
  readonly tokens: readonly Token[]
  /** Buffered bytes that begin an escape sequence but are not yet complete. */
  readonly pending: string
  /** The exact scanner state at the end of the consumed input. */
  readonly state: State
}

export type State =
  | {readonly kind: 'plain'}
  | {readonly kind: 'esc'}
  | {readonly kind: 'csi'}
  | {readonly kind: 'ss3'}
  | {readonly kind: 'osc'}
  | {readonly kind: 'dcs'}
  | {readonly kind: 'osc-st'}
  | {readonly kind: 'dcs-st'}

export type Tokenizer = {
  feed(input: string): readonly Token[]
  /** Resolve a pending partial sequence at end of input. */
  flush(): readonly Token[]
  readonly pending: string
  reset(): void
}

const ESC = '\x1b'
const BEL = '\x07'
const ST = '\x1b\\'

export function initialState(): State {
  return {kind: 'plain'}
}

/** True for CSI final bytes (0x40-0x7E). */
function isCsiFinal(code: number): boolean {
  return code >= 0x40 && code <= 0x7e
}

/**
 * Consume `input` from `state`, with `sequence` carrying any buffered prefix.
 * A control byte inside CSI parameters closes the malformed fragment as a
 * sequence and is re-scanned from plain state. When resuming in plain state,
 * `sequence` is a held lone high surrogate and seeds the text run, so it
 * rejoins a following low surrogate into one code point.
 */
export function scan(input: string, state: State, sequence = ''): Scan {
  const tokens: Token[] = []
  let text = state.kind === 'plain' ? sequence : ''
  let current = state
  let buffered = state.kind === 'plain' ? '' : sequence
  let i = 0

  const flushText = (): void => {
    if (text.length > 0) {
      tokens.push({kind: 'text', value: text})
      text = ''
    }
  }

  while (i < input.length) {
    // Read the code point with explicit bounds: a sliced chunk string must
    // never have its last high surrogate paired with the parent string's
    // next code unit, which lies outside this chunk.
    const first = input.charCodeAt(i)
    let code = first
    let paired = false
    if (first >= 0xd800 && first <= 0xdbff && i + 1 < input.length) {
      const second = input.charCodeAt(i + 1)
      if (second >= 0xdc00 && second <= 0xdfff) {
        code = 0x10000 + ((first - 0xd800) << 10) + (second - 0xdc00)
        paired = true
      }
    }
    const ch = String.fromCodePoint(code)

    // A lone high surrogate as the last code unit is half of a code point
    // whose other half may arrive in the next chunk. Hold it unconsumed in
    // the state reached so far; consuming it would split the code point.
    if (!paired && first >= 0xd800 && first <= 0xdbff && i + 1 >= input.length) {
      if (current.kind === 'plain') {
        flushText()
        return {tokens, pending: ch, state: current}
      }
      buffered += ch
      flushText()
      return {tokens, pending: buffered, state: current}
    }

    switch (current.kind) {
      case 'plain': {
        if (ch === ESC) {
          flushText()
          current = {kind: 'esc'}
          buffered = ESC
        } else {
          text += ch
        }
        i += ch.length
        break
      }
      case 'esc': {
        buffered += ch
        i += ch.length
        if (ch === '[') {
          current = {kind: 'csi'}
        } else if (ch === 'O') {
          current = {kind: 'ss3'}
        } else if (ch === ']') {
          current = {kind: 'osc'}
        } else if (ch === 'P') {
          current = {kind: 'dcs'}
        } else {
          tokens.push({kind: 'sequence', value: buffered})
          buffered = ''
          current = {kind: 'plain'}
        }
        break
      }
      case 'csi': {
        buffered += ch
        i += ch.length
        // Only a single BMP code unit can be a CSI final or a control byte;
        // an astral character is parameter content, never a final.
        if (ch.length === 1 && isCsiFinal(code)) {
          tokens.push({kind: 'sequence', value: buffered})
          buffered = ''
          current = {kind: 'plain'}
        } else if (code < 0x20 || code === 0x7f) {
          tokens.push({kind: 'sequence', value: buffered.slice(0, -1)})
          buffered = ''
          current = {kind: 'plain'}
          i -= ch.length
        }
        break
      }
      case 'ss3': {
        buffered += ch
        i += ch.length
        tokens.push({kind: 'sequence', value: buffered})
        buffered = ''
        current = {kind: 'plain'}
        break
      }
      case 'osc':
      case 'dcs': {
        buffered += ch
        i += ch.length
        if (ch === BEL) {
          tokens.push({kind: 'sequence', value: buffered})
          buffered = ''
          current = {kind: 'plain'}
        } else if (ch === ESC) {
          current = {kind: current.kind === 'osc' ? 'osc-st' : 'dcs-st'}
        }
        break
      }
      case 'osc-st':
      case 'dcs-st': {
        if (ch === '\\') {
          buffered += ch
          i += ch.length
          tokens.push({kind: 'sequence', value: buffered})
          buffered = ''
          current = {kind: 'plain'}
        } else if (ch === ESC) {
          tokens.push({kind: 'sequence', value: buffered.slice(0, -1)})
          buffered = ESC
          current = {kind: 'esc'}
          i += ch.length
        } else {
          buffered += ch
          i += ch.length
          current = {kind: current.kind === 'osc-st' ? 'osc' : 'dcs'}
        }
        break
      }
    }
  }

  // No input was consumed: a held plain-text surrogate stays held rather
  // than being flushed as a lone character.
  if (i === 0 && state.kind === 'plain' && sequence.length > 0) {
    return {tokens, pending: sequence, state: current}
  }
  flushText()
  return {tokens, pending: buffered, state: current}
}

/** A stateful tokenizer that preserves its scanner state across chunks. */
export function createTokenizer(): Tokenizer {
  let state: State = initialState()
  let pending = ''

  return {
    get pending(): string {
      return pending
    },
    feed(input: string): readonly Token[] {
      const result = scan(input, state, pending)
      state = result.state
      pending = result.pending
      return result.tokens
    },
    flush(): readonly Token[] {
      if (pending.length === 0) return []
      const last = pending.charCodeAt(pending.length - 1)
      // An incomplete code point at flush is dropped, like an incomplete
      // UTF-8 tail; the buffered prefix before it still resolves.
      const remainder = last >= 0xd800 && last <= 0xdbff ? pending.slice(0, -1) : pending
      pending = ''
      state = initialState()
      return remainder.length > 0 ? [{kind: 'sequence', value: remainder}] : []
    },
    reset(): void {
      state = initialState()
      pending = ''
    },
  }
}

export {ESC, BEL, ST}
