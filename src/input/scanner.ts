/**
 * Escape sequence boundary scanner for the input stream.
 *
 * Invariant: a token is either a complete escape sequence (starting with ESC)
 * or a run of plain text. An incomplete sequence at the end of the buffer is
 * retained as `pending` and replayed with its scanner state on the next feed,
 * so no chunk boundary can split a sequence into misparsed text.
 */

export type Token = {readonly kind: 'text'; readonly value: string} | {readonly kind: 'sequence'; readonly value: string}

export type Scan = {
  readonly tokens: readonly Token[]
  /** Buffered bytes that begin an escape sequence but are not yet complete. */
  readonly pending: string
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
 * sequence and is re-scanned from plain state.
 */
export function scan(input: string, state: State, sequence = ''): Scan {
  const tokens: Token[] = []
  let text = ''
  let current = state
  let buffered = sequence
  let i = 0

  const flushText = (): void => {
    if (text.length > 0) {
      tokens.push({kind: 'text', value: text})
      text = ''
    }
  }

  while (i < input.length) {
    const ch = input[i]!
    const code = input.charCodeAt(i)

    switch (current.kind) {
      case 'plain': {
        if (ch === ESC) {
          flushText()
          current = {kind: 'esc'}
          buffered = ESC
        } else {
          text += ch
        }
        i++
        break
      }
      case 'esc': {
        buffered += ch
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
        i++
        break
      }
      case 'csi': {
        buffered += ch
        i++
        if (isCsiFinal(code)) {
          tokens.push({kind: 'sequence', value: buffered})
          buffered = ''
          current = {kind: 'plain'}
        } else if (code < 0x20 || code === 0x7f) {
          tokens.push({kind: 'sequence', value: buffered.slice(0, -1)})
          buffered = ''
          current = {kind: 'plain'}
          i--
        }
        break
      }
      case 'ss3': {
        buffered += ch
        i++
        tokens.push({kind: 'sequence', value: buffered})
        buffered = ''
        current = {kind: 'plain'}
        break
      }
      case 'osc':
      case 'dcs': {
        buffered += ch
        i++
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
          i++
          tokens.push({kind: 'sequence', value: buffered})
          buffered = ''
          current = {kind: 'plain'}
        } else if (ch === ESC) {
          tokens.push({kind: 'sequence', value: buffered.slice(0, -1)})
          buffered = ESC
          current = {kind: 'esc'}
          i++
        } else {
          buffered += ch
          i++
          current = {kind: current.kind === 'osc-st' ? 'osc' : 'dcs'}
        }
        break
      }
    }
  }

  flushText()
  return {tokens, pending: buffered}
}

function stateFromPending(pending: string): State {
  if (pending.length === 0) return {kind: 'plain'}
  switch (pending[1]) {
    case '[': return {kind: 'csi'}
    case 'O': return {kind: 'ss3'}
    case ']': return {kind: 'osc'}
    case 'P': return {kind: 'dcs'}
    default: return {kind: 'esc'}
  }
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
      state = stateFromPending(result.pending)
      pending = result.pending
      return result.tokens
    },
    flush(): readonly Token[] {
      if (pending.length === 0) return []
      const remainder = pending
      pending = ''
      state = initialState()
      return [{kind: 'sequence', value: remainder}]
    },
    reset(): void {
      state = initialState()
      pending = ''
    },
  }
}

export {ESC, BEL, ST}
