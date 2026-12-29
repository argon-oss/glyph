/**
 * A component that always throws during render, used by the session error
 * tests to produce a real stack frame and source file on disk.
 */
export function Boom(): never {
  throw new Error('kaboom')
}
