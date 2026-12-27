/**
 * Streaming tokenizer: splits a terminal byte stream into text runs and raw
 * escape sequences.
 *
 * Invariants:
 * - All state (current state, sequence buffer, pending text) lives on the
 *   tokenizer instance. The same input split across any chunk boundaries
 *   yields the same sequence of tokens.
 * - A sequence token is always the exact raw text from ESC through its final
 *   byte or string terminator. While a sequence is incomplete it stays in the
 *   buffer and no token is emitted for it.
 * - A sequence that ends malformed (a byte that cannot continue it) is
 *   emitted as a sequence token of the bytes collected so far; the offending
 *   byte is not consumed and is processed again in the ground state. Nothing
 *   is ever dropped silently.
 * - Ground text runs are emitted as one text token per feed call; a run may
 *   therefore be split across chunks but never merged out of order.
 *
 * Scope: 7-bit escape sequences (ECMA-48). DCS, APC, PM and SOS strings are
 * terminated by ST only; OSC is terminated by BEL or ST.
 */

const ESC = 0x1b
const BEL = 0x07

type TokenizerState =
  | 'ground'
  | 'escape'
  | 'escapeIntermediate'
  | 'csi'
  | 'ss3'
  | 'osc'
  | 'dcs'
  | 'apc'
  | 'pm'
  | 'sos'
  | 'stringEscape'

export type Token =
  | {readonly type: 'text'; readonly value: string}
  | {readonly type: 'sequence'; readonly value: string}

export interface Tokenizer {
  /** Feed a chunk and return the tokens it completes. */
  feed(input: string): Token[]
  /** Drop all buffered state; the next feed starts in the ground state. */
  reset(): void
  /** The raw sequence currently buffered, or '' in the ground state. */
  buffered(): string
}

/** CSI parameter bytes: 0x30..0x3f. */
function isParamByte(code: number): boolean {
  return code >= 0x30 && code <= 0x3f
}

/** CSI intermediate bytes: 0x20..0x2f. */
function isIntermediateByte(code: number): boolean {
  return code >= 0x20 && code <= 0x2f
}

/** Final bytes shared by CSI and SS3: 0x40..0x7e. */
function isFinalByte(code: number): boolean {
  return code >= 0x40 && code <= 0x7e
}

/** Final bytes of two-character ESC sequences: 0x30..0x7e. */
function isEscFinalByte(code: number): boolean {
  return code >= 0x30 && code <= 0x7e
}

export class StreamingTokenizer implements Tokenizer {
  private state: TokenizerState = 'ground'
  private sequence = ''
  private text = ''

  feed(input: string): Token[] {
    const tokens: Token[] = []
    let i = 0
    while (i < input.length) {
      const code = input.charCodeAt(i)
      const consumed = this.step(code, input.charAt(i), tokens)
      if (consumed) i++
    }
    this.flushText(tokens)
    return tokens
  }

  reset(): void {
    this.state = 'ground'
    this.sequence = ''
    this.text = ''
  }

  buffered(): string {
    return this.sequence
  }

  private flushText(tokens: Token[]): void {
    if (this.text.length > 0) {
      tokens.push({type: 'text', value: this.text})
      this.text = ''
    }
  }

  private emitSequence(tokens: Token[]): void {
    tokens.push({type: 'sequence', value: this.sequence})
    this.sequence = ''
    this.state = 'ground'
  }

  /**
   * An ESC inside a sequence cancels it: the cancelled bytes are emitted and
   * this ESC opens a new sequence.
   */
  private restartEscape(tokens: Token[]): void {
    if (this.sequence.length > 0) {
      tokens.push({type: 'sequence', value: this.sequence})
    }
    this.sequence = '\x1b'
    this.state = 'escape'
  }

  /** Returns true when the byte was consumed by the current state. */
  private step(code: number, char: string, tokens: Token[]): boolean {
    switch (this.state) {
      case 'ground':
        if (code === ESC) {
          this.flushText(tokens)
          this.sequence = char
          this.state = 'escape'
        } else {
          this.text += char
        }
        return true

      case 'escape':
        return this.stepEscape(code, char, tokens)

      case 'escapeIntermediate':
        return this.stepEscapeIntermediate(code, char, tokens)

      case 'csi':
        return this.stepCsi(code, char, tokens)

      case 'ss3':
        return this.stepSs3(code, char, tokens)

      case 'osc':
      case 'dcs':
      case 'apc':
      case 'pm':
      case 'sos':
        return this.stepString(code, char, tokens)

      case 'stringEscape':
        return this.stepStringEscape(code, char, tokens)
    }
  }

  private stepEscape(code: number, char: string, tokens: Token[]): boolean {
    if (code === ESC) {
      this.restartEscape(tokens)
      return true
    }
    switch (char) {
      case '[':
        this.sequence += char
        this.state = 'csi'
        return true
      case ']':
        this.sequence += char
        this.state = 'osc'
        return true
      case 'P':
        this.sequence += char
        this.state = 'dcs'
        return true
      case '_':
        this.sequence += char
        this.state = 'apc'
        return true
      case '^':
        this.sequence += char
        this.state = 'pm'
        return true
      case 'X':
        this.sequence += char
        this.state = 'sos'
        return true
      case 'O':
        this.sequence += char
        this.state = 'ss3'
        return true
      default:
        break
    }
    if (isIntermediateByte(code)) {
      this.sequence += char
      this.state = 'escapeIntermediate'
      return true
    }
    if (isEscFinalByte(code)) {
      this.sequence += char
      this.emitSequence(tokens)
      return true
    }
    this.emitSequence(tokens)
    return false
  }

  private stepEscapeIntermediate(code: number, char: string, tokens: Token[]): boolean {
    if (code === ESC) {
      this.restartEscape(tokens)
      return true
    }
    if (isIntermediateByte(code)) {
      this.sequence += char
      return true
    }
    if (isEscFinalByte(code)) {
      this.sequence += char
      this.emitSequence(tokens)
      return true
    }
    this.emitSequence(tokens)
    return false
  }

  private stepCsi(code: number, char: string, tokens: Token[]): boolean {
    if (code === ESC) {
      this.restartEscape(tokens)
      return true
    }
    if (isParamByte(code)) {
      // Parameter bytes must precede intermediate bytes; a parameter byte in
      // the intermediate section makes the sequence malformed.
      if (this.sawCsiIntermediate()) {
        this.emitSequence(tokens)
        return false
      }
      this.sequence += char
      return true
    }
    if (isIntermediateByte(code)) {
      this.sequence += char
      return true
    }
    if (isFinalByte(code)) {
      this.sequence += char
      this.emitSequence(tokens)
      return true
    }
    this.emitSequence(tokens)
    return false
  }

  /** The last byte of a CSI buffer is an intermediate iff it is in 0x20..0x2f. */
  private sawCsiIntermediate(): boolean {
    const last = this.sequence.charCodeAt(this.sequence.length - 1)
    return isIntermediateByte(last)
  }

  private stepSs3(code: number, char: string, tokens: Token[]): boolean {
    if (code === ESC) {
      this.restartEscape(tokens)
      return true
    }
    if (isFinalByte(code)) {
      this.sequence += char
      this.emitSequence(tokens)
      return true
    }
    this.emitSequence(tokens)
    return false
  }

  private stepString(code: number, char: string, tokens: Token[]): boolean {
    if (code === ESC) {
      this.sequence += char
      this.state = 'stringEscape'
      return true
    }
    if (code === BEL && this.state === 'osc') {
      this.sequence += char
      this.emitSequence(tokens)
      return true
    }
    this.sequence += char
    return true
  }

  private stepStringEscape(code: number, char: string, tokens: Token[]): boolean {
    if (char === '\\') {
      this.sequence += char
      this.emitSequence(tokens)
      return true
    }
    // The byte after ESC is not '\': the string ended without a terminator.
    // Surface the collected bytes (without the ESC) and let the ESC open a
    // new sequence, which reprocesses this byte.
    tokens.push({type: 'sequence', value: this.sequence.slice(0, -1)})
    this.sequence = '\x1b'
    this.state = 'escape'
    return false
  }
}

export function createTokenizer(): Tokenizer {
  return new StreamingTokenizer()
}
