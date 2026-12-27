/**
 * ANSI/VT byte constants and byte-class predicates shared by the tokenizer
 * and the sequence parsers (ECMA-48).
 *
 * Invariants:
 * - Byte classes are mutually exclusive for a valid sequence: parameter
 *   bytes 0x30..0x3f, intermediate bytes 0x20..0x2f, final bytes 0x40..0x7e.
 * - This module holds constants only; no state.
 */

/** ESC, the introducer of every escape sequence. */
export const ESC = '\x1b'
/** BEL, cancels an OSC string. */
export const BEL = '\x07'
/** ST, the string terminator (`ESC \`). */
export const ST = `${ESC}\\`
/** CSI introducer (`ESC [`). */
export const CSI_PREFIX = `${ESC}[`
/** OSC introducer (`ESC ]`). */
export const OSC_PREFIX = `${ESC}]`

/** C0 control bytes the parser interprets by name. */
export const C0 = {
  BEL: 0x07,
  HT: 0x09,
  LF: 0x0a,
  VT: 0x0b,
  FF: 0x0c,
  CR: 0x0d,
  ESC: 0x1b,
  DEL: 0x7f,
} as const

/** Bytes after ESC that introduce a control or string sequence. */
export const ESC_INTRODUCER = {
  CSI: 0x5b, // [
  OSC: 0x5d, // ]
  DCS: 0x50, // P
  SOS: 0x58, // X
  PM: 0x5e, // ^
  APC: 0x5f, // _
  SS3: 0x4f, // O
  ST: 0x5c, // \
} as const

/** Check whether a code unit is a CSI parameter byte (0x30..0x3f). */
export function isParamByte(code: number): boolean {
  return code >= 0x30 && code <= 0x3f
}

/** Check whether a code unit is a CSI intermediate byte (0x20..0x2f). */
export function isIntermediateByte(code: number): boolean {
  return code >= 0x20 && code <= 0x2f
}

/** Check whether a code unit is a CSI/SS3 final byte (0x40..0x7e). */
export function isFinalByte(code: number): boolean {
  return code >= 0x40 && code <= 0x7e
}

/** Check whether a code unit is a two-character ESC final byte (0x30..0x7e). */
export function isEscFinalByte(code: number): boolean {
  return code >= 0x30 && code <= 0x7e
}
