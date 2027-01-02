/**
 * Public surface of the hooks layer.
 *
 * Everything outside this layer imports from this file only.
 */

export {useInput, type InputHandler, type InputKey, type UseInputOptions} from './use-input.ts'
export {useApp} from './use-app.ts'
export {useStdin} from './use-stdin.ts'
export {useSelection} from './use-selection.ts'
export {useHasSelection} from './use-has-selection.ts'
export {useTerminalFocus} from './use-terminal-focus.ts'
export {useTerminalTitle} from './use-terminal-title.ts'
export {useTerminalViewport} from './use-terminal-viewport.ts'
export {useDeclaredCursor} from './use-declared-cursor.ts'
export {useInterval} from './use-interval.ts'
export {useAnimationFrame, type AnimationFrameCallback} from './use-animation-frame.ts'
export {useTabStatus} from './use-tab-status.ts'
export {useSearchHighlight} from './use-search-highlight.ts'
export {useBoxMetrics, type BoxMetrics} from './use-box-metrics.ts'
