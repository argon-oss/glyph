import test from 'node:test'
import assert from 'node:assert/strict'
import {Component, createElement, useContext, useEffect, useRef, useState} from 'react'
import type {DOMElement} from '../../src/dom/index.ts'
import type {ReactElement, ReactNode} from 'react'
import {
  AlternateScreen,
  Box,
  Button,
  GlyphError,
  StdoutContext,
  Text,
  TimingContext,
  createRoot,
  render,
  useAnimationFrame,
  useApp,
  useBoxMetrics,
  useDeclaredCursor,
  useHasSelection,
  useInput,
  useInterval,
  useSearchHighlight,
  useSelection,
  useStdin,
  useTabStatus,
  useTerminalFocus,
  useTerminalTitle,
  useTerminalViewport,
  type BoxMetrics,
  type FrameDiagnostics,
  type TimingContextValue,
} from '../../src/index.ts'
import {createFakeStderr, createFakeStdin, createFakeStdout} from '../helpers/fake-tty.ts'
import {Boom} from '../fixtures/boom.ts'

function setup(columns = 20, rows = 5) {
  return {
    stdin: createFakeStdin(),
    stdout: createFakeStdout({columns, rows}),
    stderr: createFakeStderr(),
  }
}

const CLEAR_HOME = '\u001b[2J\u001b[H'
/** Resolve once `condition` holds; poll briefly and fail with `describe()` after the deadline. */
async function waitFor(condition: () => boolean, describe: () => string, deadlineMs = 2000): Promise<void> {
  const start = Date.now()
  for (;;) {
    if (condition()) return
    if (Date.now() - start >= deadlineMs) {
      throw new Error(`waitFor timed out after ${deadlineMs}ms: ${describe()}`)
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 5)
    })
  }
}

/** Remove SGR and cursor movements so wrapped overlay text can be matched as plain words. */
function strip(bytes: string): string {
  return bytes.replace(/\u001b\[[0-9;?]*H/g, ' ').replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '')
}
const HIDE = '\u001b[?25l'
const SHOW = '\u001b[?25h'

function App(props: {readonly name: string}): ReactElement {
  return createElement(Box, null, createElement(Text, null, props.name))
}

test('render mounts, writes the first frame, rerenders as a patch and cleans up on unmount', () => {
  const tty = setup()
  const instance = render(createElement(App, {name: 'hi'}), tty)
  assert.equal(tty.stdout.bytes(), `${CLEAR_HOME}\u001b[1;1Hhi${HIDE}`)
  assert.equal(tty.stdin.dataListeners(), 1)
  assert.equal(tty.stdout.resizeListeners(), 1)
  assert.equal(tty.stdin.resumeCalls(), 1)
  assert.equal(tty.stdin.isPaused(), false)
  tty.stdout.take()

  instance.rerender(createElement(App, {name: 'bye'}))
  assert.equal(tty.stdout.take(), `\u001b[1;1Hbye${HIDE}`)
  instance.rerender(createElement(App, {name: 'bye'}))
  assert.equal(tty.stdout.take(), '')

  instance.unmount()
  assert.equal(tty.stdout.take(), SHOW)
  assert.equal(tty.stdin.dataListeners(), 0)
  assert.equal(tty.stdout.resizeListeners(), 0)
  assert.equal(tty.stdin.pauseCalls(), 1)
  assert.equal(tty.stdin.isPaused(), true)
})

test('unmount is idempotent and render after unmount throws', () => {
  const tty = setup()
  const instance = render(createElement(App, {name: 'a'}), tty)
  instance.unmount()
  const after = tty.stdout.bytes()
  instance.unmount()
  assert.equal(tty.stdout.bytes(), after)
  assert.throws(() => instance.rerender(createElement(App, {name: 'b'})), /cannot render after unmount/)
})

test('createRoot renders on demand, waits for exit and resolves waitUntilExit once', async () => {
  const tty = setup()
  const root = createRoot(tty)
  let exit: (error?: Error) => void = () => undefined
  function Exit(): ReactElement {
    exit = useApp().exit
    return createElement(Text, null, 'ready')
  }
  root.render(createElement(Exit))
  assert.match(tty.stdout.bytes(), /ready/)
  let resolved = 0
  const wait = root.waitUntilExit().then(() => {
    resolved += 1
  })
  exit()
  await wait
  assert.equal(resolved, 1)
  assert.equal(tty.stdin.dataListeners(), 0)
  assert.equal(tty.stdout.resizeListeners(), 0)
  // A second exit or unmount after exit changes nothing.
  exit()
  root.unmount()
  await root.waitUntilExit()
  assert.equal(resolved, 1)
})

test('useApp().exit inside an input handler disposes after the event and refuses the rest of the chunk', async () => {
  const tty = setup()
  const seen: string[] = []
  function Quit(): ReactElement {
    const app = useApp()
    useInput((input) => {
      seen.push(input)
      if (input === 'q') app.exit()
    })
    return createElement(Text, null, 'x')
  }
  const instance = render(createElement(Quit), tty)
  const wait = instance.waitUntilExit()
  tty.stdin.emit('aqz')
  await wait
  assert.deepEqual(seen, ['a', 'q'])
  assert.equal(tty.stdin.dataListeners(), 0)
  assert.deepEqual(tty.stdin.rawModeCalls, [true, false])
  assert.ok(tty.stdout.bytes().endsWith(SHOW))
})

test('exit(error) writes the error to stderr and still disposes', async () => {
  const tty = setup()
  let exit: (error?: Error) => void = () => undefined
  function Failing(): ReactElement {
    exit = useApp().exit
    return createElement(Text, null, 'x')
  }
  const instance = render(createElement(Failing), tty)
  const wait = instance.waitUntilExit()
  exit(new Error('boom'))
  await wait
  assert.match(tty.stderr.bytes(), /^Error: boom/)
  assert.equal(tty.stdin.dataListeners(), 0)
})

test('Ctrl+C exits by default before input reaches the app; exitOnCtrlC: false delivers it', async () => {
  const tty = setup()
  const seen: string[] = []
  function App(): ReactElement {
    useInput((input) => {
      seen.push(input)
    })
    return createElement(Text, null, 'x')
  }
  const first = render(createElement(App), tty)
  const wait = first.waitUntilExit()
  tty.stdin.emit('\x03')
  await wait
  assert.deepEqual(seen, [])
  assert.equal(tty.stdin.dataListeners(), 0)

  const other = setup()
  const second = render(createElement(App), {...other, exitOnCtrlC: false})
  other.stdin.emit('\x03')
  assert.deepEqual(seen, ['c'])
  assert.equal(other.stdin.dataListeners(), 1)
  second.unmount()
})

test('Ctrl+C is ignored while exitOnCtrlC is off and no handler consumes it otherwise', () => {
  const tty = setup()
  const seen: [string, boolean][] = []
  function App(): ReactElement {
    useInput((input, key) => {
      seen.push([input, key.ctrl])
    })
    return createElement(Text, null, 'x')
  }
  const instance = render(createElement(App), {...tty, exitOnCtrlC: false})
  tty.stdin.emit('\x03')
  assert.deepEqual(seen, [['c', true]])
  instance.unmount()
})

test('a key event commits its state update before the input chunk returns and paints one frame', () => {
  const tty = setup()
  function Counter(): ReactElement {
    const [count, setCount] = useState(0)
    useInput((input) => {
      if (input === '+') setCount((value) => value + 1)
    })
    return createElement(Text, null, `n=${count}`)
  }
  const instance = render(createElement(Counter), tty)
  tty.stdout.take()
  tty.stdin.emit('+')
  assert.equal(tty.stdout.take(), `\u001b[1;3H1${HIDE}`)
  tty.stdin.emit('\x1b[A')
  assert.equal(tty.stdout.take(), '')
  instance.unmount()
})

test('DOM handlers run through the dispatcher: a click focuses, presses and updates state', () => {
  const tty = setup()
  let presses = 0
  function App(): ReactElement {
    const [count, setCount] = useState(0)
    return createElement(
      Button,
      {
        onPress: () => {
          presses += 1
          setCount((value) => value + 1)
        },
      },
      createElement(Text, null, `n=${count}`),
    )
  }
  const instance = render(createElement(App), tty)
  tty.stdout.take()
  // Left press and release on cell (0, 0): SGR 1006.
  tty.stdin.emit('\x1b[<0;1;1M\x1b[<0;1;1m')
  assert.equal(presses, 1)
  assert.equal(tty.stdout.take(), `\u001b[1;3H1${HIDE}`)
  instance.unmount()
})

test('autoFocus focuses the first marked element so keys reach it', () => {
  const tty = setup()
  let presses = 0
  function App(): ReactElement {
    return createElement(Button, {autoFocus: true, onPress: () => (presses += 1)}, createElement(Text, null, 'Go'))
  }
  const instance = render(createElement(App), tty)
  tty.stdin.emit('\r')
  assert.equal(presses, 1)
  tty.stdin.emit(' ')
  assert.equal(presses, 2)
  instance.unmount()
})

test('raw mode is acquired once for concurrent holders and released only after the last one leaves', () => {
  const tty = setup()
  function Holder(props: {readonly active: boolean}): ReactElement {
    useInput(() => undefined, {isActive: props.active})
    return createElement(Text, null, 'h')
  }
  const instance = render(
    createElement(Box, null, createElement(Holder, {active: true}), createElement(Holder, {active: true})),
    tty,
  )
  assert.deepEqual(tty.stdin.rawModeCalls, [true])
  assert.equal(tty.stdin.isRaw, true)
  instance.rerender(
    createElement(Box, null, createElement(Holder, {active: false}), createElement(Holder, {active: true})),
  )
  assert.deepEqual(tty.stdin.rawModeCalls, [true])
  instance.rerender(
    createElement(Box, null, createElement(Holder, {active: false}), createElement(Holder, {active: false})),
  )
  assert.deepEqual(tty.stdin.rawModeCalls, [true, false])
  assert.equal(tty.stdin.isRaw, false)
  instance.unmount()
})

test('a holder still active at unmount releases raw mode once', () => {
  const tty = setup()
  function Holder(): ReactElement {
    useInput(() => undefined)
    return createElement(Text, null, 'h')
  }
  const instance = render(createElement(Holder), tty)
  assert.deepEqual(tty.stdin.rawModeCalls, [true])
  instance.unmount()
  assert.deepEqual(tty.stdin.rawModeCalls, [true, false])
})

test('a non-TTY stdin does not support raw mode and useInput reports it', () => {
  const tty = setup()
  const plainStdin = createFakeStdin({isTTY: false, rawModeSupported: false})
  const stdinCalls = plainStdin.rawModeCalls
  let supported: boolean | null = null
  let isTty: boolean | undefined | null = null
  function App(): ReactElement {
    function Probe(): ReactElement {
      const stdin = useStdin()
      useInput(() => undefined)
      supported = stdin.isRawModeSupported
      isTty = stdin.stdin.isTTY
      return createElement(Text, null, 'p')
    }
    return createElement(Box, null, createElement(Probe))
  }
  const instance = render(createElement(App), {...tty, stdin: plainStdin})
  assert.equal(supported, false)
  assert.equal(isTty, undefined)
  assert.deepEqual(stdinCalls, [])
  instance.unmount()
})

test('onFrame reports diagnostics for emitted frames only and derived clear reasons', () => {
  const tty = setup()
  const frames: FrameDiagnostics[] = []
  const instance = render(createElement(App, {name: 'hi'}), {...tty, onFrame: (diagnostics) => frames.push(diagnostics)})
  assert.equal(frames.length, 1)
  const first = frames[0]
  assert.ok(first !== undefined)
  assert.equal(first.clearReason, 'first-frame')
  assert.equal(first.fullRepaint, true)
  // clear + text + cursor
  assert.equal(first.patches, 3)
  assert.equal(first.cellsChanged, 2)
  assert.ok(first.timings.render >= 0 && first.timings.diff >= 0 && first.timings.serialize >= 0 && first.timings.write >= 0)

  instance.rerender(createElement(App, {name: 'hi'}))
  assert.equal(frames.length, 1)

  instance.rerender(createElement(App, {name: 'bye'}))
  assert.equal(frames.length, 2)
  const second = frames[1]
  assert.ok(second !== undefined)
  assert.equal(second.clearReason, null)
  assert.equal(second.fullRepaint, false)
  assert.equal(second.cellsChanged, 3)

  tty.stdout.resize(30, 5)
  assert.equal(frames.length, 3)
  assert.equal(frames[2]?.clearReason, 'resize')
  assert.equal(frames[2]?.fullRepaint, true)

  instance.unmount()
  assert.equal(frames.length, 3)
})

test('a stdout resize repaints at the new viewport, updates the context and is ignored when unchanged', () => {
  const tty = setup()
  const seen: string[] = []
  function Sized(): ReactElement {
    const viewport = useTerminalViewport()
    seen.push(`${viewport.width}x${viewport.height}`)
    return createElement(Text, null, `${viewport.width}x${viewport.height}`)
  }
  const instance = render(createElement(Sized), tty)
  assert.equal(tty.stdout.bytes(), `${CLEAR_HOME}\u001b[1;1H20x5${HIDE}`)
  tty.stdout.take()
  tty.stdout.resize(20, 5)
  assert.equal(tty.stdout.take(), '')
  tty.stdout.resize(30, 4)
  assert.equal(tty.stdout.take(), `${CLEAR_HOME}\u001b[1;1H30x4${HIDE}`)
  assert.equal(seen[seen.length - 1], '30x4')
  instance.unmount()
})

test('a resize repaints even when no component reads the viewport', () => {
  const tty = setup()
  const instance = render(createElement(Text, null, 'x'), tty)
  tty.stdout.take()
  tty.stdout.resize(30, 5)
  assert.equal(tty.stdout.take(), `${CLEAR_HOME}\u001b[1;1Hx${HIDE}`)
  instance.unmount()
})

test('a missing stdout size falls back to 80x24', () => {
  const tty = setup()
  tty.stdout.columns = undefined
  tty.stdout.rows = undefined
  let size = ''
  function Sized(): ReactElement {
    const viewport = useTerminalViewport()
    size = `${viewport.width}x${viewport.height}`
    return createElement(Text, null, 'x')
  }
  const instance = render(createElement(Sized), tty)
  assert.equal(size, '80x24')
  instance.unmount()
})

test('useTerminalTitle writes OSC 2 on mount and change and resets on unmount', () => {
  const tty = setup()
  function Titled(props: {readonly title: string | null}): ReactElement {
    useTerminalTitle(props.title)
    return createElement(Text, null, 't')
  }
  const instance = render(createElement(Titled, {title: 'First'}), tty)
  const bytes = tty.stdout.bytes()
  assert.ok(bytes.includes('\u001b]2;First\u001b\\'))
  tty.stdout.take()
  instance.rerender(createElement(Titled, {title: 'Second'}))
  assert.ok(tty.stdout.take().includes('\u001b]2;Second\u001b\\'))
  tty.stdout.take()
  instance.rerender(createElement(Titled, {title: 'Second'}))
  assert.equal(tty.stdout.take(), '')
  instance.unmount()
  const tail = tty.stdout.take()
  assert.ok(tail.startsWith('\u001b]2;\u001b\\'))
})

test('title and tab-status text is sanitized so control bytes never reach the terminal', () => {
  const tty = setup()
  function Titled(): ReactElement {
    useTerminalTitle('a\u001b[2Jb\u0007')
    useTabStatus({status: 'x;y\\z\u001b'})
    return createElement(Text, null, 't')
  }
  const instance = render(createElement(Titled), tty)
  const bytes = tty.stdout.bytes()
  assert.ok(bytes.includes('\u001b]2;a[2Jb\u001b\\'))
  assert.ok(bytes.includes('\u001b]21337;status=x\\;y\\\\z\u001b\\'))
  instance.unmount()
})

test('useTabStatus encodes each field as set or cleared and resets on unmount', () => {
  const tty = setup()
  function Tabs(props: {readonly status: Parameters<typeof useTabStatus>[0]}): ReactElement {
    useTabStatus(props.status)
    return createElement(Text, null, 't')
  }
  const instance = render(
    createElement(Tabs, {
      status: {indicator: {type: 'named', name: 'red'}, status: 'busy', statusColor: {type: 'rgb', r: 1, g: 2, b: 3}},
    }),
    tty,
  )
  assert.ok(tty.stdout.bytes().includes('\u001b]21337;indicator=#cd0000;status=busy;status-color=#010203\u001b\\'))
  tty.stdout.take()
  instance.rerender(createElement(Tabs, {status: {indicator: null, status: 'idle'}}))
  assert.ok(tty.stdout.take().includes('\u001b]21337;indicator=;status=idle\u001b\\'))
  tty.stdout.take()
  instance.rerender(createElement(Tabs, {status: {}}))
  assert.equal(tty.stdout.take(), '')
  instance.unmount()
  const tail = tty.stdout.take()
  assert.ok(tail.startsWith('\u001b]21337;indicator=;status=;status-color=\u001b\\'))
})

test('useDeclaredCursor moves the emitted cursor and restoring null hides it', () => {
  const tty = setup()
  function Cursor(props: {readonly declared: {readonly x: number; readonly y: number; readonly visible: boolean} | null}): ReactElement {
    useDeclaredCursor(props.declared)
    return createElement(Text, null, 'c')
  }
  const instance = render(createElement(Cursor, {declared: {x: 2, y: 1, visible: true}}), tty)
  assert.equal(tty.stdout.bytes(), `${CLEAR_HOME}\u001b[1;1Hc${SHOW}\u001b[2;3H`)
  tty.stdout.take()
  instance.rerender(createElement(Cursor, {declared: null}))
  assert.equal(tty.stdout.take(), `${HIDE}`)
  instance.unmount()
})

test('useSearchHighlight returns the session match count and recomputes it when the screen changes', () => {
  const tty = setup(30, 5)
  let highlight: {readonly query: string; readonly matchCount: number} | null = null
  function Search(props: {readonly text: string}): ReactElement {
    highlight = useSearchHighlight('ab')
    return createElement(Text, null, props.text)
  }
  const instance = render(createElement(Search, {text: 'abab ab'}), tty)
  assert.deepEqual(highlight, {query: 'ab', matchCount: 3})
  instance.rerender(createElement(Search, {text: 'ab'}))
  assert.deepEqual(highlight, {query: 'ab', matchCount: 1})
  instance.unmount()
})

test('AlternateScreen enters before the first frame, forces a full repaint and leaves on unmount', () => {
  const tty = setup()
  function App(): ReactElement {
    return createElement(AlternateScreen, null, createElement(Text, null, 'alt'))
  }
  const instance = render(createElement(App), tty)
  assert.equal(tty.stdout.bytes(), `\u001b[?1049h${CLEAR_HOME}\u001b[1;1Halt${HIDE}`)
  tty.stdout.take()
  instance.unmount()
  assert.equal(tty.stdout.take(), `\u001b[?1049l${SHOW}`)
})

test('the mouse selection is exposed through useSelection and cleared through clear()', () => {
  const tty = setup()
  let text = ''
  let selected = false
  let clear: () => void = () => undefined
  function Selectable(): ReactElement {
    const selection = useSelection()
    selected = useHasSelection()
    text = selection.text
    clear = selection.clear
    return createElement(Text, null, 'hello world')
  }
  const instance = render(createElement(Selectable), tty)
  // Press at (0,0), drag to (4,0), release: selects "hello".
  tty.stdin.emit('\x1b[<0;1;1M\x1b[<32;5;1M\x1b[<0;5;1m')
  assert.equal(selected, true)
  assert.equal(text, 'hello')
  clear()
  assert.equal(selected, false)
  assert.equal(text, '')
  instance.unmount()
})

test('a focus response updates useTerminalFocus without writing a frame', () => {
  const tty = setup()
  const states: string[] = []
  function Focused(): ReactElement {
    states.push(useTerminalFocus())
    return createElement(Text, null, 'f')
  }
  const instance = render(createElement(Focused), tty)
  tty.stdout.take()
  // CSI I (focus in) and CSI O (focus out), routed as terminal responses.
  tty.stdin.emit('\x1b[O')
  assert.equal(states[states.length - 1], 'blurred')
  tty.stdin.emit('\x1b[I')
  assert.equal(states[states.length - 1], 'focused')
  assert.equal(tty.stdout.take(), '')
  instance.unmount()
})

test('useStdin and useApp expose the session streams and exit', () => {
  const tty = setup()
  let exitType = ''
  let ttyFlag: boolean | undefined
  function Probe(): ReactElement {
    const app = useApp()
    const stdin = useStdin()
    exitType = typeof app.exit
    ttyFlag = stdin.stdin.isTTY
    return createElement(Text, null, 'p')
  }
  const instance = render(createElement(Probe), tty)
  assert.equal(exitType, 'function')
  assert.equal(ttyFlag, true)
  instance.unmount()
})

test('useInput sessions expose isRawModeEnabled through useStdin and follow holder changes', () => {
  const tty = setup()
  const seen: boolean[] = []
  function Reader(props: {readonly active: boolean}): ReactElement {
    useInput(() => undefined, {isActive: props.active})
    seen.push(useStdin().isRawModeEnabled)
    return createElement(Text, null, 'r')
  }
  const instance = render(createElement(Reader, {active: false}), tty)
  assert.equal(seen[seen.length - 1], false)
  instance.rerender(createElement(Reader, {active: true}))
  assert.equal(seen[seen.length - 1], true)
  instance.rerender(createElement(Reader, {active: false}))
  assert.equal(seen[seen.length - 1], false)
  instance.unmount()
})

test('an uncaught component error renders an ErrorOverview with a source excerpt and keeps the session alive', () => {
  const tty = setup(80, 30)
  const frames: FrameDiagnostics[] = []
  const instance = render(createElement(Boom), {...tty, onFrame: (diagnostics) => frames.push(diagnostics)})
  const output = tty.stdout.bytes()
  assert.ok(output.includes('GlyphError: kaboom'))
  assert.ok(output.includes('code GLYPH_RENDER_ERROR'))
  assert.ok(output.includes('caused by Error: kaboom'))
  assert.ok(output.includes('boom.ts'))
  assert.ok(output.includes('throw new Error'))
  assert.equal(tty.stderr.bytes(), '')
  assert.equal(tty.stdin.dataListeners(), 1)
  instance.unmount()
  assert.equal(tty.stdin.dataListeners(), 0)
  assert.equal(tty.stdout.resizeListeners(), 0)
})

test('a non-Error throw is wrapped with its string form and the overlay names no stack frames', () => {
  const tty = setup()
  function Thrower(): never {
    throw 'plain failure'
  }
  const instance = render(createElement(Thrower), tty)
  const output = strip(tty.stdout.bytes())
  assert.match(output, /GlyphError: plain failure/)
  assert.doesNotMatch(output, / at /)
  instance.unmount()
})

test('an error thrown by an effect is caught by the session', () => {
  const tty = setup()
  function EffectBoom(): ReactElement {
    useEffect(() => {
      throw new Error('effect boom')
    }, [])
    return createElement(Text, null, 'never')
  }
  const instance = render(createElement(EffectBoom), tty)
  // The viewport is 20 columns wide, so the message wraps onto a second row.
  assert.match(strip(tty.stdout.bytes()), /GlyphError: effect boom/)
  instance.unmount()
})

test('a user error boundary inside the tree handles its error without the session overlay', () => {
  const tty = setup()
  function Thrower(): never {
    throw new Error('handled inside')
  }
  class Boundary extends Component<{readonly children?: ReactNode}, {readonly error: Error | null}> {
    override state: {readonly error: Error | null} = {error: null}
    static getDerivedStateFromError(error: Error): {readonly error: Error} {
      return {error}
    }
    override render(): ReactNode {
      return this.state.error === null
        ? this.props.children
        : createElement(Text, null, `caught ${this.state.error.message}`)
    }
  }
  const instance = render(createElement(Boundary, null, createElement(Thrower)), tty)
  assert.match(strip(tty.stdout.bytes()), /caught handled inside/)
  assert.doesNotMatch(tty.stdout.bytes(), /GlyphError/)
  instance.unmount()
})

test('useInterval and an animation-frame loop are cancelled on unmount and leave no timers', (t: test.TestContext) => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']})
  const tty = setup()
  let ticks = 0
  let frames = 0
  function Ticker(): ReactElement {
    useInterval(() => {
      ticks += 1
    }, 10)
    useAnimationFrame(() => {
      frames += 1
    })
    return createElement(Text, null, `t${ticks}`)
  }
  const instance = render(createElement(Ticker), tty)
  t.mock.timers.tick(32)
  assert.equal(ticks, 3)
  assert.ok(frames >= 1)
  const settledFrames = frames
  instance.unmount()
  t.mock.timers.tick(100)
  assert.equal(ticks, 3)
  assert.equal(frames, settledFrames)
})

test('patchConsole routes console writes through the session, forces a full repaint and restores on unmount', () => {
  const tty = setup()
  const originals = {log: console.log}
  try {
    const instance = render(createElement(Text, null, 'x'), {...tty, patchConsole: true})
    tty.stdout.take()
    assert.notEqual(console.log, originals.log)
    console.log('hello', 42)
    // The write is followed by a full repaint because the console output
    // invalidated the previous frame.
    assert.equal(tty.stdout.take(), `hello 42\n${CLEAR_HOME}\u001b[1;1Hx${HIDE}`)
    instance.unmount()
    assert.equal(console.log, originals.log)
  } finally {
    console.log = originals.log
  }
})

test('without patchConsole the console is untouched and a long session leaves no listeners after unmount', () => {
  const tty = setup()
  const original = console.log
  const instance = render(createElement(Text, null, 'x'), tty)
  assert.equal(console.log, original)
  instance.unmount()
  assert.equal(tty.stdin.dataListeners(), 0)
  assert.equal(tty.stdout.resizeListeners(), 0)
})

test('exit() from a timer callback disposes the session and cancels the remaining timers', async (t: test.TestContext) => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']})
  const tty = setup()
  let ticks = 0
  function Ticker(): ReactElement {
    const app = useApp()
    useInterval(() => {
      ticks += 1
      if (ticks === 2) app.exit()
    }, 10)
    return createElement(Text, null, `t${ticks}`)
  }
  const instance = render(createElement(Ticker), tty)
  const wait = instance.waitUntilExit()
  t.mock.timers.tick(10)
  assert.equal(ticks, 1)
  t.mock.timers.tick(10)
  await wait
  assert.equal(ticks, 2)
  t.mock.timers.tick(100)
  assert.equal(ticks, 2)
  assert.equal(tty.stdin.dataListeners(), 0)
})

test('a title cleared to null mid-mount writes the reset once and unmount writes nothing more', () => {
  const tty = setup()
  function Titled(props: {readonly title: string | null}): ReactElement {
    useTerminalTitle(props.title)
    return createElement(Text, null, 't')
  }
  const instance = render(createElement(Titled, {title: 'A'}), tty)
  tty.stdout.take()
  instance.rerender(createElement(Titled, {title: null}))
  assert.ok(tty.stdout.take().startsWith('\u001b]2;\u001b\\'))
  instance.unmount()
  assert.equal(tty.stdout.take(), SHOW)
})

test('a Box ref-as-prop receives the DOMElement through the session and clears on unmount', () => {
  const tty = setup()
  const seen: {current: DOMElement | null}[] = []
  function App(): ReactElement {
    const ref = useRef<DOMElement | null>(null)
    seen.push(ref)
    return createElement(Box, {ref, width: 4, height: 2}, createElement(Text, null, 'hi'))
  }
  const instance = render(createElement(App), tty)
  const ref = seen[0]
  assert.ok(ref !== undefined)
  assert.equal(ref.current?.nodeName, 'glyph-box')
  assert.match(tty.stdout.bytes(), /hi/)
  instance.unmount()
  assert.equal(ref.current, null)
})

test('useBoxMetrics returns the painted rect of a fixed-size Box through the session', () => {
  const tty = setup(24, 8)
  let captured: BoxMetrics | null = null
  let originRef: {current: DOMElement | null} | null = null
  function App(props: {readonly label: string}): ReactElement {
    const ref = useRef<DOMElement | null>(null)
    originRef = ref
    captured = useBoxMetrics(ref)
    return createElement(
      Box,
      null,
      createElement(Box, {ref, position: 'absolute', top: 1, left: 3, width: 8, height: 2, borderStyle: 'single'}),
      createElement(Text, null, props.label),
    )
  }
  const instance = render(createElement(App, {label: 'a'}), tty)
  assert.deepEqual(captured, {width: 8, height: 2, left: 3, top: 1})
  const first = captured

  // An unrelated rerender with unchanged rects keeps the same metrics identity.
  instance.rerender(createElement(App, {label: 'b'}))
  assert.deepEqual(captured, {width: 8, height: 2, left: 3, top: 1})
  assert.equal(captured, first)

  // A resize that moves nothing reports no new metrics object either; a real
  // rect change must publish. Shrinking the box width publishes new metrics.
  function Sized(props: {readonly width: number}): ReactElement {
    const ref = useRef<DOMElement | null>(null)
    originRef = ref
    captured = useBoxMetrics(ref)
    return createElement(Box, {ref, position: 'absolute', top: 0, left: 0, width: props.width, height: 1})
  }
  instance.rerender(createElement(Sized, {width: 8}))
  tty.stdout.take()
  assert.deepEqual(captured, {width: 8, height: 1, left: 0, top: 0})
  instance.rerender(createElement(Sized, {width: 5}))
  assert.deepEqual(captured, {width: 5, height: 1, left: 0, top: 0})
  assert.ok(originRef !== null)
  instance.unmount()
})

test('GlyphError is part of the public surface', () => {
  const error = new GlyphError({code: 'X', message: 'm', cause: new Error('c'), componentStack: ' at App'})
  assert.equal(error.name, 'GlyphError')
  assert.equal(error.code, 'X')
  assert.equal(error.componentStack, ' at App')
  assert.ok(error.cause instanceof Error)
})

/** A stdout wrapper that throws once when a write starts with `prefix`, then delegates. */
function throwingOn(prefix: string, message: string, stdout: {write(data: string): boolean}) {
  const calls: string[] = []
  let failed = false
  return {
    calls,
    write(data: string): boolean {
      calls.push(data)
      if (!failed && data.startsWith(prefix)) {
        failed = true
        throw new Error(message)
      }
      return stdout.write(data)
    },
  }
}

test('dispose isolates a throwing write: exit still resolves, listeners are removed and the cursor is restored', async () => {
  const base = setup()
  const flaky = throwingOn('\u001b]2;\u001b\\', 'EPIPE reset', base.stdout)
  let exit: (error?: Error) => void = () => undefined
  function Titled(): ReactElement {
    exit = useApp().exit
    useTerminalTitle('T')
    return createElement(Text, null, 't')
  }
  const instance = render(createElement(Titled), {...base, stdout: {...base.stdout, write: flaky.write}})
  base.stdout.take()
  const wait = instance.waitUntilExit()
  // Unmount through exit, not a direct unmount: the reset write fails once.
  exit()
  await wait
  assert.equal(base.stdin.dataListeners(), 0)
  assert.equal(base.stdout.resizeListeners(), 0)
  assert.match(base.stderr.bytes(), /EPIPE reset/)
  assert.equal(flaky.calls.filter((call) => call === '\u001b]2;\u001b\\').length, 1)
  assert.equal(flaky.calls[flaky.calls.length - 1], SHOW)
})

test('dispose still resolves waitUntilExit and removes listeners when the first reset write throws on direct unmount', async () => {
  const base = setup()
  const flaky = throwingOn('\u001b]2;\u001b\\', 'EPIPE title', base.stdout)
  function Titled(): ReactElement {
    useTerminalTitle('T')
    return createElement(Text, null, 't')
  }
  const instance = render(createElement(Titled), {...base, stdout: {...base.stdout, write: flaky.write}})
  base.stdout.take()
  instance.unmount()
  await instance.waitUntilExit()
  assert.equal(base.stdin.dataListeners(), 0)
  assert.equal(base.stdout.resizeListeners(), 0)
  assert.equal(flaky.calls[flaky.calls.length - 1], SHOW)
})

test('exit(error) disposes and resolves even when stderr throws while writing the error', async () => {
  const base = setup()
  const failingStderr = {
    write(_data: string): boolean {
      throw new Error('stderr EPIPE')
    },
  }
  let exit: (error?: Error) => void = () => undefined
  function Failing(): ReactElement {
    exit = useApp().exit
    return createElement(Text, null, 'x')
  }
  const instance = render(createElement(Failing), {...base, stderr: failingStderr})
  const wait = instance.waitUntilExit()
  exit(new Error('boom'))
  await wait
  assert.equal(base.stdin.dataListeners(), 0)
  assert.equal(base.stdout.resizeListeners(), 0)
  assert.ok(base.stdout.bytes().endsWith(SHOW))
})

test('an AlternateScreen mounted asynchronously enters the alternate screen before any frame is painted', async () => {
  const tty = setup()
  function App(): ReactElement {
    const [show, setShow] = useState(false)
    useEffect(() => {
      void Promise.resolve().then(() => setShow(true))
    }, [])
    return show
      ? createElement(AlternateScreen, null, createElement(Text, null, 'alt'))
      : createElement(Text, null, 'main')
  }
  const frames: FrameDiagnostics[] = []
  const instance = render(createElement(App), {...tty, onFrame: (diagnostics) => frames.push(diagnostics)})
  tty.stdout.take()
  // React schedules the async setState commit on its own task; wait for the
  // second frame instead of guessing a delay, so the byte assertion below
  // observes the exact sequence the session produced.
  await waitFor(
    () => frames.length >= 2,
    () => `second frame not painted; frames=${frames.length} bytes=${JSON.stringify(tty.stdout.bytes())}`,
  )
  assert.equal(tty.stdout.take(), `\u001b[?1049h${CLEAR_HOME}\u001b[1;1Halt${HIDE}`)
  // Only the first frame and the post-enter full repaint; nothing between.
  assert.equal(frames.length, 2)
  assert.equal(frames[1]?.clearReason, 'first-frame')
  instance.unmount()
})

test('an onFrame throw on the first frame still returns a usable Instance and reports to stderr', () => {
  const tty = setup()
  let throwOnce = true
  const instance = render(createElement(Text, null, 'x'), {
    ...tty,
    onFrame: () => {
      if (throwOnce) {
        throwOnce = false
        throw new Error('onFrame boom')
      }
    },
  })
  assert.match(tty.stderr.bytes(), /onFrame boom/)
  assert.match(tty.stdout.bytes(), /x/)
  tty.stdout.take()
  instance.rerender(createElement(Text, null, 'y'))
  assert.equal(tty.stdout.take(), `\u001b[1;1Hy${HIDE}`)
  instance.unmount()
  assert.equal(tty.stdin.dataListeners(), 0)
})

test('an onFrame throw on an input-triggered frame does not escape the data handler and raw mode is released on unmount', () => {
  const other = setup()
  let calls = 0
  function Ticker(): ReactElement {
    const [count, setCount] = useState(0)
    useInput((input) => {
      if (input === '+') setCount((value) => value + 1)
    })
    return createElement(Text, null, `n=${count}`)
  }
  const instance = render(createElement(Ticker), {
    ...other,
    onFrame: () => {
      calls += 1
      if (calls > 1) throw new Error('frame sink failed')
    },
  })
  other.stdout.take()
  assert.doesNotThrow(() => other.stdin.emit('+'))
  assert.equal(calls, 2)
  assert.match(other.stderr.bytes(), /frame sink failed/)
  assert.deepEqual(other.stdin.rawModeCalls, [true])
  instance.unmount()
  assert.deepEqual(other.stdin.rawModeCalls, [true, false])
  assert.equal(other.stdin.dataListeners(), 0)
})

test('post-dispose timers from TimingContext create no real timers', async () => {
  const tty = setup()
  const holder: {timing: TimingContextValue | null} = {timing: null}
  function Capture(): ReactElement {
    holder.timing = useContext(TimingContext)
    return createElement(Text, null, 't')
  }
  const instance = render(createElement(Capture), tty)
  instance.unmount()
  const timing = holder.timing
  if (timing === null) throw new Error('timing context missing')
  const countTimeouts = (): number => process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length
  const before = countTimeouts()
  const a = timing.scheduleTimeout(() => undefined, 5000)
  const b = timing.scheduleInterval(() => undefined, 5000)
  const c = timing.requestAnimationFrame(() => undefined)
  // No real timer is created, so nothing is pending and the process can exit.
  assert.equal(countTimeouts(), before)
  timing.cancelTimeout(a)
  timing.cancelInterval(b)
  timing.cancelAnimationFrame(c)
})

test('invalid delays still throw RangeError after dispose', () => {
  const tty = setup()
  const holder: {timing: TimingContextValue | null} = {timing: null}
  function Capture(): ReactElement {
    holder.timing = useContext(TimingContext)
    return createElement(Text, null, 't')
  }
  const instance = render(createElement(Capture), tty)
  instance.unmount()
  const timing = holder.timing
  if (timing === null) throw new Error('timing context missing')
  assert.throws(() => timing.scheduleTimeout(() => undefined, -1), RangeError)
  assert.throws(() => timing.scheduleInterval(() => undefined, Number.NaN), RangeError)
})

test('a startup attach failure rolls back and a retry attaches every listener and the console patch', () => {
  const tty = setup()
  const baseOn = tty.stdout.on.bind(tty.stdout)
  let failOnce = true
  const flakyStdout = {
    ...tty.stdout,
    on(event: 'resize', listener: () => void) {
      if (failOnce) {
        failOnce = false
        throw new Error('resize attach failed')
      }
      return baseOn(event, listener)
    },
  }
  const originalLog = console.log
  try {
    assert.throws(
      () => render(createElement(Text, null, 'x'), {...tty, stdout: flakyStdout, patchConsole: true}),
      /resize attach failed/,
    )
    assert.equal(tty.stdin.dataListeners(), 0)
    assert.equal(tty.stdin.resumeCalls(), 0)
    assert.equal(console.log, originalLog)
    const instance = render(createElement(Text, null, 'x'), {...tty, stdout: flakyStdout, patchConsole: true})
    assert.equal(tty.stdin.dataListeners(), 1)
    assert.equal(tty.stdout.resizeListeners(), 1)
    assert.equal(tty.stdin.resumeCalls(), 1)
    assert.notEqual(console.log, originalLog)
    assert.match(tty.stdout.bytes(), /x/)
    instance.unmount()
    assert.equal(console.log, originalLog)
    assert.equal(tty.stdin.dataListeners(), 0)
    assert.equal(tty.stdout.resizeListeners(), 0)
  } finally {
    console.log = originalLog
  }
})

test('two title holders hand off at the session level and releasing the top restores the previous title', () => {
  const tty = setup()
  function Title(props: {readonly name: string | null}): ReactElement {
    useTerminalTitle(props.name)
    return createElement(Text, null, 't')
  }
  function App(props: {readonly top: boolean}): ReactElement {
    return createElement(
      Box,
      null,
      createElement(Title, {name: 'base'}),
      props.top ? createElement(Title, {name: 'top'}) : null,
    )
  }
  const instance = render(createElement(App, {top: true}), tty)
  assert.ok(tty.stdout.bytes().includes('\u001b]2;top\u001b\\'))
  tty.stdout.take()
  instance.rerender(createElement(App, {top: false}))
  assert.ok(tty.stdout.take().includes('\u001b]2;base\u001b\\'))
  tty.stdout.take()
  instance.unmount()
  assert.ok(tty.stdout.take().startsWith('\u001b]2;\u001b\\'))
})

test('write() from the stdout context invalidates the diff base so the next frame is a full repaint', () => {
  const tty = setup()
  const holder: {write: ((data: string) => void) | null} = {write: null}
  function App(props: {readonly name: string}): ReactElement {
    holder.write = useContext(StdoutContext)?.write ?? null
    return createElement(Text, null, props.name)
  }
  const frames: FrameDiagnostics[] = []
  const instance = render(createElement(App, {name: 'a'}), {...tty, onFrame: (diagnostics) => frames.push(diagnostics)})
  tty.stdout.take()
  const write = holder.write
  if (write === null) throw new Error('stdout context missing')
  write('external\n')
  assert.equal(tty.stdout.take(), 'external\n')
  instance.rerender(createElement(App, {name: 'b'}))
  assert.ok(tty.stdout.take().startsWith(CLEAR_HOME))
  assert.equal(frames[frames.length - 1]?.clearReason, 'first-frame')
  instance.unmount()
})

test('a failure while building the overlay is reported to stderr and render still returns an Instance', () => {
  const tty = setup()
  function Thrower(): never {
    const error = new Error('outer failure')
    Object.defineProperty(error, 'stack', {
      get(): string {
        throw new Error('stack getter failed')
      },
    })
    throw error
  }
  const instance = render(createElement(Thrower), tty)
  assert.match(tty.stderr.bytes(), /stack getter failed/)
  assert.equal(tty.stdin.dataListeners(), 1)
  tty.stdout.take()
  // The session stays usable: a rerender that succeeds paints again.
  instance.rerender(createElement(Text, null, 'recovered'))
  assert.match(tty.stdout.take(), /recovered/)
  instance.unmount()
  assert.equal(tty.stdin.dataListeners(), 0)
})

test('a non-writable console method during patchConsole rolls back the methods already patched', (t: test.TestContext) => {
  const tty = setup()
  const descriptor = Object.getOwnPropertyDescriptor(console, 'warn')
  if (descriptor === undefined) throw new Error('console.warn descriptor missing')
  const originals = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
    debug: console.debug,
  }
  const restoreAll = (): void => {
    Object.defineProperty(console, 'warn', descriptor)
    console.log = originals.log
    console.info = originals.info
    console.error = originals.error
    console.debug = originals.debug
  }
  t.after(restoreAll)
  try {
    // A non-writable, configurable method: the assignment throws in strict mode.
    Object.defineProperty(console, 'warn', {...descriptor, writable: false, configurable: true})
    assert.throws(() => render(createElement(Text, null, 'x'), {...tty, patchConsole: true}), TypeError)
    assert.equal(console.log, originals.log)
    assert.equal(console.info, originals.info)
    assert.equal(console.error, originals.error)
    assert.equal(console.debug, originals.debug)
    assert.equal(tty.stdin.dataListeners(), 0)
    assert.equal(tty.stdout.resizeListeners(), 0)
    // resume() ran before the console install failed and was rolled back.
    assert.equal(tty.stdin.resumeCalls(), 1)
    // Restore a writable console and retry: every method is patched once and
    // unmount restores the exact originals.
    restoreAll()
    const instance = render(createElement(Text, null, 'x'), {...tty, patchConsole: true})
    assert.notEqual(console.log, originals.log)
    assert.notEqual(console.warn, originals.warn)
    instance.unmount()
    assert.equal(console.log, originals.log)
    assert.equal(console.info, originals.info)
    assert.equal(console.warn, originals.warn)
    assert.equal(console.error, originals.error)
    assert.equal(console.debug, originals.debug)
  } finally {
    restoreAll()
  }
})

test('a throwing resume() at startup rolls back and a retry attaches every listener', () => {
  const tty = setup()
  const baseResume = tty.stdin.resume.bind(tty.stdin)
  let failOnce = true
  const flakyStdin = {
    ...tty.stdin,
    resume() {
      if (failOnce) {
        failOnce = false
        throw new Error('resume failed')
      }
      return baseResume()
    },
  }
  assert.throws(() => render(createElement(Text, null, 'x'), {...tty, stdin: flakyStdin}), /resume failed/)
  assert.equal(tty.stdin.dataListeners(), 0)
  assert.equal(tty.stdout.resizeListeners(), 0)
  assert.equal(tty.stdin.isPaused(), true)
  const instance = render(createElement(Text, null, 'x'), {...tty, stdin: flakyStdin})
  assert.equal(tty.stdin.dataListeners(), 1)
  assert.equal(tty.stdout.resizeListeners(), 1)
  assert.equal(tty.stdin.isPaused(), false)
  assert.match(tty.stdout.bytes(), /x/)
  instance.unmount()
  assert.equal(tty.stdin.dataListeners(), 0)
  assert.equal(tty.stdout.resizeListeners(), 0)
})

test('a throwing stdin.off during dispose still resolves waitUntilExit and attempts the remaining resets', async () => {
  const base = setup()
  let offCalls = 0
  const flakyStdin = {
    ...base.stdin,
    off(event: 'data', listener: (chunk: string | Uint8Array) => void) {
      offCalls += 1
      if (offCalls === 1) throw new Error('off failed')
      return base.stdin.off(event, listener)
    },
  }
  function Titled(): ReactElement {
    useTerminalTitle('T')
    return createElement(Text, null, 't')
  }
  const instance = render(createElement(Titled), {...base, stdin: flakyStdin})
  base.stdout.take()
  instance.unmount()
  await instance.waitUntilExit()
  assert.match(base.stderr.bytes(), /off failed/)
  assert.equal(base.stdout.resizeListeners(), 0)
  assert.ok(base.stdout.take().startsWith('\u001b]2;\u001b\\'))
  assert.ok(base.stdout.bytes().endsWith(SHOW))
  assert.equal(offCalls, 1)
})

test('a lone Escape reaches useInput only after the 50 ms disambiguation timeout and paints like any key', (t: test.TestContext) => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']})
  const tty = setup()
  const seen: string[] = []
  function App(): ReactElement {
    const [label, setLabel] = useState('before')
    useInput((_input, key) => {
      if (key.escape) {
        seen.push('escape')
        setLabel('escaped')
      }
    })
    return createElement(Text, null, `key=${label}`)
  }
  const instance = render(createElement(App), tty)
  tty.stdout.take()
  tty.stdin.emit('\x1b')
  assert.deepEqual(seen, [])
  t.mock.timers.tick(49)
  assert.deepEqual(seen, [])
  t.mock.timers.tick(1)
  assert.deepEqual(seen, ['escape'])
  assert.equal(tty.stdout.take(), `\u001b[1;5Hescap\u001b[1;11Hd${HIDE}`)
  // The timer fired once: no second Escape and no re-armed timer follows.
  t.mock.timers.tick(200)
  assert.deepEqual(seen, ['escape'])
  instance.unmount()
})

test('an escape sequence split across chunks within the window stays Up and never surfaces as Escape', (t: test.TestContext) => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']})
  const tty = setup()
  const seen: string[] = []
  function App(): ReactElement {
    useInput((input, key) => {
      seen.push(key.escape ? 'escape' : key.upArrow ? 'up' : input)
    })
    return createElement(Text, null, 'x')
  }
  const instance = render(createElement(App), tty)
  tty.stdin.emit('\x1b')
  t.mock.timers.tick(30)
  tty.stdin.emit('[A')
  assert.deepEqual(seen, ['up'])
  t.mock.timers.tick(100)
  assert.deepEqual(seen, ['up'])
  instance.unmount()
})

test('after the timeout a split escape sequence is Escape followed by literal text', (t: test.TestContext) => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']})
  const tty = setup()
  const seen: string[] = []
  function App(): ReactElement {
    useInput((input, key) => {
      seen.push(key.escape ? 'escape' : key.upArrow ? 'up' : input)
    })
    return createElement(Text, null, 'x')
  }
  const instance = render(createElement(App), tty)
  tty.stdin.emit('\x1b')
  t.mock.timers.tick(50)
  assert.deepEqual(seen, ['escape'])
  tty.stdin.emit('[A')
  assert.deepEqual(seen, ['escape', '[', 'A'])
  t.mock.timers.tick(100)
  assert.deepEqual(seen, ['escape', '[', 'A'])
  instance.unmount()
})

test('complete events in a chunk dispatch immediately and a trailing lone Escape follows at the timeout', (t: test.TestContext) => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']})
  const tty = setup()
  const seen: string[] = []
  function App(): ReactElement {
    useInput((input, key) => {
      seen.push(key.escape ? 'escape' : key.upArrow ? 'up' : input)
    })
    return createElement(Text, null, 'x')
  }
  const instance = render(createElement(App), tty)
  tty.stdin.emit('a\x1b[A\x1b')
  assert.deepEqual(seen, ['a', 'up'])
  t.mock.timers.tick(50)
  assert.deepEqual(seen, ['a', 'up', 'escape'])
  instance.unmount()
})

test('unmount while an Escape is pending cancels the timer and no event arrives afterwards', async (t: test.TestContext) => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']})
  const tty = setup()
  const seen: string[] = []
  function App(): ReactElement {
    useInput((_input, key) => {
      if (key.escape) seen.push('escape')
    })
    return createElement(Text, null, 'x')
  }
  const instance = render(createElement(App), tty)
  const wait = instance.waitUntilExit()
  tty.stdin.emit('\x1b')
  assert.deepEqual(seen, [])
  instance.unmount()
  await wait
  t.mock.timers.tick(100)
  assert.deepEqual(seen, [])
  assert.equal(tty.stdin.dataListeners(), 0)
})

test('Ctrl+C while an Escape is pending exits and the pending Escape never arrives', async (t: test.TestContext) => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']})
  const tty = setup()
  const seen: string[] = []
  function App(): ReactElement {
    useInput((_input, key) => {
      if (key.escape) seen.push('escape')
    })
    return createElement(Text, null, 'x')
  }
  const instance = render(createElement(App), tty)
  const wait = instance.waitUntilExit()
  tty.stdin.emit('\x1b')
  tty.stdin.emit('\x03')
  await wait
  assert.deepEqual(seen, [])
  t.mock.timers.tick(100)
  assert.deepEqual(seen, [])
  assert.equal(tty.stdin.dataListeners(), 0)
})
