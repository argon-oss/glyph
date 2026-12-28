/**
 * Shared parameter parsing for the input decoders.
 *
 * Contract: split on `;`; empty input yields `[]`; every part must match
 * `/^\d+$/` and denote a safe integer, otherwise the result is `null`.
 * Callers treat `null` as "not this protocol" and fall through to unknown.
 */

export function numericParams(raw: string): number[] | null {
  if (raw.length === 0) return []
  const result: number[] = []
  for (const part of raw.split(';')) {
    if (!/^\d+$/.test(part)) return null
    const value = Number(part)
    if (!Number.isSafeInteger(value)) return null
    result.push(value)
  }
  return result
}
