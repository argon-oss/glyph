/**
 * Streaming input decoder skeleton; decoding rules are added in subsequent slices.
 */

import type {InputEvent, InputParser} from './types.ts'

export class Parser implements InputParser {
  feed(input: string | Uint8Array): InputEvent[] {
    return []
  }

  flush(): InputEvent[] {
    return []
  }

  reset(): void {}
}

export function createInputParser(): InputParser {
  return new Parser()
}
