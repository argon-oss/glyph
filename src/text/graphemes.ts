/**
 * Grapheme cluster segmentation for the text layer.
 *
 * Invariants:
 * - The segmenter implements extended grapheme clusters per UAX #29.
 * - Concatenating the returned clusters reproduces the input string exactly.
 */

const SEGMENTER = new Intl.Segmenter('en', {granularity: 'grapheme'})

/** Split `text` into its extended grapheme clusters. */
export function graphemes(text: string): string[] {
  const clusters: string[] = []
  for (const {segment} of SEGMENTER.segment(text)) {
    clusters.push(segment)
  }
  return clusters
}
