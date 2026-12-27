/**
 * Deep value equality for plain JSON-like style, attribute and text values.
 *
 * Invariant: two values are equal when every defined own enumerable property
 * (or array element) is equal recursively; a missing key and an explicit
 * `undefined` carry the same value.
 */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)) {
    return true
  }
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
    return false
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false
    return a.every((value, index) => deepEqual(value, b[index]))
  }
  const left = definedEntries(a)
  const right = definedEntries(b)
  if (left.size !== right.size) return false
  for (const [key, value] of left) {
    if (!right.has(key) || !deepEqual(value, right.get(key))) return false
  }
  return true
}

function definedEntries(value: object): Map<string, unknown> {
  const entries = new Map<string, unknown>()
  for (const [key, entry] of Object.entries(value)) {
    if (entry !== undefined) entries.set(key, entry)
  }
  return entries
}
