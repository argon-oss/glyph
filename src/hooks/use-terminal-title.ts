/**
 * `useTerminalTitle`: set the terminal window title while the component is
 * mounted.
 *
 * Invariant: holds a title claim on the terminal context for the whole mount:
 * the title is set on mount, updated when it changes, and the claim is
 * released on unmount. Claims are ordered by tree position in the terminal
 * context (a descendant overrides its ancestor, a later sibling overrides an
 * earlier one), so a component that mounts while another title is active
 * restores that title when it unmounts, and the last unmount restores the
 * title from before any claim. `null` asks the terminal for its default title. The
 * component never writes escape bytes; the terminal context owns the
 * encoding.
 */
import {useTerminalClaim} from '../components/index.ts'

export function useTerminalTitle(title: string | null): void {
  useTerminalClaim((terminal, value, order) => terminal.claimTitle(value, order), title, JSON.stringify(title))
}
