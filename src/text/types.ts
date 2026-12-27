/**
 * Public types of the text layer.
 *
 * Invariants:
 * - `TextWrapMode` is a closed union; every consumer switches exhaustively.
 * - Every mode is a pure function of its input string and target width.
 */

/**
 * How `wrapText` fits text into a column width.
 *
 * - `wrap`: break lines at word boundaries, and inside a word when it is
 *   longer than the width. Existing newlines are preserved.
 * - `truncate`: alias of `truncate-end`, kept as a distinct name because it
 *   is the vocabulary the layout layer is written against.
 * - `truncate-end`: keep the start of the text, end it with an ellipsis.
 * - `truncate-start`: keep the end of the text, start it with an ellipsis.
 * - `truncate-middle`: keep both ends of the text, join them with an ellipsis.
 *
 * Truncate modes never introduce a newline: they return a single line that
 * fits the width.
 */
export type TextWrapMode =
  | 'wrap'
  | 'truncate'
  | 'truncate-start'
  | 'truncate-middle'
  | 'truncate-end'
