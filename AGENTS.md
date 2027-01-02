# glyph

A terminal UI engine for React, built from first principles. Runtime dependencies are the React runtime: `react` and its host-config reconciler `react-reconciler` (which pulls `scheduler`).

> Status: implementation complete and reviewed, pre-release. All layers (`termio`, `text`, `layout`, `dom`, `renderer`, `screen`, `frame`, `input`, `components`, `hooks`) are built and reviewed (task 0003 closed after two review rounds); `session.ts` and the public `src/index.ts` surface are implemented and reviewed (task 0004 closed after two review rounds). Two runnable demos live in `examples/` (`npm run demo`, `npm run demo:agent`). The architecture sections below are the binding contract; where they say "exported from `src/<layer>/index.ts`" the shipped surface is the actual `index.ts` of that layer.

## Principles

1. **One runtime.** Runtime dependencies are the React runtime — `react` and `react-reconciler` (with its single transitive `scheduler`) — as peer dependencies. Everything else — ANSI parsing, text measurement, line wrapping, flex layout, color emission, key parsing, terminal capability handling — is our code, in this repository.
2. **The terminal is the only output.** `glyph` writes bytes to a stream and reads bytes from a stream. It never inspects the caller's process, environment, or framework. No imports from host internals (`src/*`), no globals other than the explicitly declared ones.
3. **Immutability at the boundaries.** The termio parser, text measurement, and layout engine are pure or locally stateful. Frames are values: `Frame` goes in, `Patch[]` comes out, `Screen` is derived. Side effects live only in the session layer.
4. **Composable layers, no cycles.** Each layer talks only to the layer below it. Dependencies flow downward; the public entry points are the only place that wires layers together.
5. **Tested by evidence.** ANSI in → frames out. Every terminal protocol feature has a golden test. No feature is "done" until a test demonstrates it.
6. **Clean from the first line.** Code is written to be read as a specification. A workaround, a special case, or a swallow-and-continue is a defect even if every test is green. The contract below is binding, not aspirational.
7. **Simple by design (KISS).** Every design is as simple as the required behavior allows — no simpler. Simplicity means fewer concepts, owners and branches to prove correct, not fewer lines. Never simplify away external protocol conformance, error/cancellation/cleanup paths, boundary validation, security, or required functionality — that complexity is irreducible. Simplicity is an argument in review, never a reason to skip a test. The full discipline is the universal "Simplicity Discipline (KISS)" section in `~/.config/opencode/AGENTS.md`.

## Clean code contract

Language models drift toward locally plausible, globally wrong code: patches for symptoms, special cases for the test at hand, defensive `try/catch`, flags that turn one function into two. This repository is organized against that drift. The rules below are not style preferences.

### Before writing code

- **State the invariant first.** One or two sentences: what must always hold, and where it is enforced. If it cannot be stated, the design is not ready.
- **Types before bodies.** Define the data shapes and the boundary of each function before implementing it. If an existing type does not fit, change the type — do not widen it with `any`, optional fields, or flags.
- **One change, one reason.** Every edit answers a single question. An unrelated cleanup is a separate change.
- **Design from the boundary.** A problem is fixed at the layer that owns the invariant, never at the layer where it happened to surface.
- **Simplest design that fits the invariant.** Before coding, name the moving parts the design needs and delete any the invariant does not require (see Principle 7 and the universal Simplicity Discipline in `~/.config/opencode/AGENTS.md`). A design that needs more than two sentences of special cases is not ready.
- **Falsification first.** For any non-trivial change, decide what observation would prove it wrong before running anything.

### Banned patterns

These are defects. There is no acceptable variant of them in this repository.

- Fixing a symptom while leaving the cause. If the same failure class can recur next week, the change is incomplete.
- Special-casing an input, a terminal, a test fixture, or a platform to make an expected result appear.
- `try/catch` that swallows an error, logs and continues, or exists "just in case". Catch only what is expected and can be handled; rethrow everything else with context.
- `@ts-ignore`, `@ts-expect-error`, `as any`, `as unknown as`, and non-null assertions used to silence the type checker. Fix the type, or narrow the value explicitly.
- Magic sleeps, timer guesses, or retry loops around deterministic failures. Ordering comes from the protocol; if it cannot, make the ordering explicit in the design.
- Boolean flag parameters that switch a function between two behaviors. Use two functions, or a discriminated-union option.
- Back channels between layers: importing another layer's internal state, mutating shared objects from afar, or reaching around the public interface.
- Optional parameters, exported helpers, and re-exports that exist for exactly one caller.
- Identifiers or comments containing "hack", "workaround", "compat", "legacy", "for now", "fixme". They mark a design that has not been finished.
- Dead code, commented-out code, unreachable branches, TODOs without an owner and a trigger condition.
- Copy-paste with small edits. Extract the shared rule or write the two cases deliberately.
- Comments that narrate what the code does. Comments state *why* and the invariant.
- Silent fallbacks: defaults for values that must be present, `??` / `||` chains papering over missing state.

### Required patterns

- **Pure where possible.** Parsing, measurement, layout, diffing, and serialization take inputs and return outputs. State lives in an explicit object, passed in, never in a module-level variable.
- **Total functions at the boundaries.** Parsers and decoders return a domain result (value or typed error), never throw for expected input. Exhaustive `switch` over every union member; the compiler proves completeness.
- **Invariants at the boundary.** Validate once where data enters the system, then trust the type inside.
- **Errors carry the chain.** Wrap with context and preserve the original cause. A failure is either handled at the layer that can handle it or propagated.
- **Resource ownership is explicit.** Whoever opens a listener, timer, or subscription closes it on every path, including cancellation and error.
- **Small units.** A function that needs a section header inside its body is two functions. A file that needs a table of contents is two files.
- **Every behavior has a test.** A test names the invariant it proves. Golden fixtures are the specification for terminal behavior; a snapshot never legitimizes output nobody reasoned about.
- **Tests never bend production code.** No test-only branches, exports, or flags. If code must expose something for a test, the seam is wrong.

### Stop rule

Two failed attempts at the same fix means the hypothesis was wrong. Stop editing. Re-read the failing code and the error from scratch, challenge the assumption, and write a minimal reproduction. Do not try variations of a known-failed edit.

## Reference material carries the same standard

The reference implementation in `../ink-proprietarnii/` (and its `РАЗБОР.md`) is evidence of **what** the old system does, never a template for **how** glyph is built. Where the reference is a consequence of its history — compiler output, host imports, module-level state, stubs, product-specific constants — glyph does not reproduce it. When the reference and this contract disagree, this contract wins; when the reference shows a behavior worth keeping, glyph re-derives it from an invariant and a test.

A specific piece of reference code is never copied. It is read, its behavior is named as an invariant, and the invariant is implemented from scratch with a test that the old code would also satisfy.

### Definition of done

A slice is done only when all of these hold, verified in this order:

1. The invariant is written down and the code enforces it at the stated boundary.
2. The full test suite and type check pass with real output.
3. Self-review as a stranger: explain every line, delete anything that cannot be explained, confirm nothing exists only for a specific input.
4. No item from the banned list is present; no dependency was added beyond the React runtime (`react`, `react-reconciler`, `scheduler`) and the dev allowlist.
5. The behavior is covered by a test that would fail without the change.
6. The change is as simple as the invariant allows: no speculative abstraction, no second source of truth, redundant code removed in the same change, and no external-standard, error-path or validation behavior was simplified away.

## Architecture

```
src/
  termio/        ANSI/VT parser: bytes -> semantic actions (SGR, CSI, OSC, DCS, ESC)
  text/          grapheme & width measurement, wrapping, bidi, tab stops, SGR emission
  layout/        flex layout engine (own implementation, no Yoga)
  dom/           element tree, attributes, styles, dirty propagation
  renderer/      React reconciler host config -> dom/
  screen/        cell grid, char/hyperlink interning, diffing, patches
  frame/         frame model, screen-to-ANSI serialization, flicker control
  input/         key/mouse/paste parsing, event dispatch, focus, selection, hit testing
  components/    Box, Text, ScrollBox, Button, Link, Spacer, Newline, AlternateScreen, ErrorOverview, contexts
  hooks/         useInput, useApp, useSelection, useTerminalViewport, ...
  session.ts     render / createRoot / instances; owns streams and lifecycle
  index.ts       public API surface
examples/        runnable demo apps against the public API (not part of the package)
```

### Module boundary rule (binding)

Each layer has a directory and an `index.ts` that is its **entire** public surface. Outside a layer, import only from that `index.ts`; an import that reaches into `layer/other.ts` from a different layer is a violation. Inside a layer, files import each other freely.

- A layer depends only on layers listed below it in the diagram. `termio` depends on nothing. `text` depends on `termio`. `layout` depends on nothing shaped like a terminal. Cycles are never allowed, not even through `index.ts`.
- Shared terminology lives in the layer that owns the concept. If two layers need the same type, it belongs to the lower one. Duplicating a type to avoid an import is a defect.
- The public package surface is `src/index.ts` and nothing else.

### Source conventions

- Relative imports carry the `.ts`/`.tsx` extension (the repo runs ESM TypeScript directly under Node's type stripping and `tsc` rewrites extensions on build).
- Tests live in the top-level `test/` directory, mirroring `src/` (`test/termio/...`), and are named `*.test.ts`. Do not put tests inside `src/`.
- Use `node:test` and `node:assert/strict` only. No test framework dependency.
- `tsconfig.json` is strict with `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `erasableSyntaxOnly`. Code must compile with no errors and no suppression comments.
- Commands: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`. `npm run lint` enforces the mechanical part of this contract: banned type escapes and non-null assertions in `src/`, module-level `let`, marker words, empty `catch`, file naming, React/Node/timer confinement, cross-layer imports through `index.ts`, and layer dependency order. The rules are maintained in `argon-oss/spinel` and `spinel.config.json` at the repository root is the authoritative configuration; until spinel is published to npm, `scripts/lint.mjs` remains the CI runner and `scripts/lint-parity.mjs` checks parity against a sibling `../spinel` checkout when one is present (skipping cleanly when absent).

### Layer interface contracts

These are stable names the rest of the repository is being written against. Implement them as written; add to them freely, never rename them without updating every consumer.

#### `termio` — `src/termio/index.ts`

```ts
export type Color =
  | {readonly type: 'default'}
  | {readonly type: 'named'; readonly name: NamedColor}          // 16 ANSI names
  | {readonly type: 'indexed'; readonly index: number}            // 0..255
  | {readonly type: 'rgb'; readonly r: number; readonly g: number; readonly b: number}

export type UnderlineStyle = 'none' | 'single' | 'double' | 'curly' | 'dotted' | 'dashed'
export type TextStyle = {
  readonly fg: Color
  readonly bg: Color
  readonly bold: boolean
  readonly dim: boolean
  readonly italic: boolean
  readonly underline: UnderlineStyle
  readonly blink: boolean
  readonly inverse: boolean
  readonly hidden: boolean
  readonly strikethrough: boolean
  readonly overline: boolean
}
export function defaultStyle(): TextStyle
export function stylesEqual(a: TextStyle, b: TextStyle): boolean

export type Action = /* discriminated union on `type`, exhaustive switch required */
  | {readonly type: 'text'; readonly text: string; readonly style: TextStyle}
  | {readonly type: 'cursor'; /* CUU/CUD/CUF/CUB/CNL/CPL/CHA/CUP/HVP/VPA/SCORC */ readonly direction: CursorDirection; readonly count: number}
  | {readonly type: 'erase'; readonly target: 'display' | 'line' | 'scrollback'; ...}
  | {readonly type: 'scroll'; readonly direction: 'up' | 'down'; readonly count: number}
  | {readonly type: 'region'; readonly top: number; readonly bottom: number}   // DECSTBM
  | {readonly type: 'mode'; readonly mode: number; readonly enabled: boolean}  // DEC private modes
  | {readonly type: 'sgr'; readonly params: string}
  | {readonly type: 'link'; readonly uri: string; readonly params: string}
  | {readonly type: 'title'; readonly kind: 'window' | 'icon'; readonly text: string}
  | {readonly type: 'tabstatus'; ...}
  | {readonly type: 'reset'}
  | {readonly type: 'bell'}
  | {readonly type: 'unknown'; readonly sequence: string}

export interface Parser {
  readonly style: TextStyle
  reset(): void
  feed(input: string): Action[]
}
export class StreamingParser implements Parser { constructor(); ... }   // incremental across chunks
export function createParser(): Parser
```

`TextStyle` is the canonical style type for the whole repository: later layers import it from `termio` rather than defining their own. The concrete `Action` variants are the implementer's to finish; the rule is that every variant the parser can emit is in the union and the union is exhaustive.

#### Cross-layer types

- Geometry (`Point`, `Size`, `Rectangle`, `Edges`) lives in `src/layout/geometry.ts` and is exported from `src/layout/index.ts`. `termio` and `text` do not need it. `screen` and `frame` import it from `layout`.
- `text` exports from `src/text/index.ts`: `stringWidth(text: string): number`, `wrapText(text: string, width: number, mode: TextWrapMode): string`, `expandTabs(text: string, width?: number): string`, `styleToSgr(...)`, `reorderBidi(clusters: readonly string[], direction?: BidiDirection): BidiResult`, `resolveBidiClasses(classes: readonly BidiClass[], paragraphLevel: 0 | 1): {readonly levels: readonly (number | null)[]; readonly visual: readonly number[]}`, `mirrorCluster(cluster: string): string`. The `BidiResult`/`BidiDirection`/`BidiClass` types are exported too. Wrapping operates on plain text and returns a string; style mapping is done by `frame/paint.ts` from the DOM's text segments (the structured `StyledSegment` representation is not used yet). Bidi reordering (`text/bidi.ts`) implements UAX #9 through L2 for a single paragraph, with mirroring reported as data, and passes the full Unicode 18.0.0 BidiCharacterTest and BidiTest suites. The `resolveBidiClasses` class-level path carries no code points, so bracket pairing and mirroring only fire through `reorderBidi`.
- `layout` exports `createLayoutNode()` and the `LayoutNode` interface. The interface is defined by the implementer from the properties `glyph` exposes; it must cover the `Styles` surface listed in `README`/`AGENTS` (`flexDirection`, `flexWrap`, `alignItems`, `justifyContent`, `gap`, margins, padding, borders, absolute positioning, min/max, percentages). No Yoga dependency.


### Layers

#### 1. `termio/` — the terminal parser

Streaming, semantic parser for the terminal byte stream. Input is `string | Uint8Array` chunks; output is a sequence of actions, not tokens.

- **Owns:** SGR (`sgr.ts`), CSI (`csi.ts`), OSC (`osc.ts`, incl. hyperlinks, titles, clipboard, DECRQM), DEC (`dec.ts`), ESC (`esc.ts`), tokenizer and streaming `Parser`.
- **Guarantees:** incremental feeding; state survives across chunks; unknown sequences are surfaced, never dropped silently; malformed input never throws — it yields an error action.
- **Does not:** know about the DOM, React, or the screen.

#### 2. `text/` — measurement and emission

- `stringWidth`: grapheme clusters, East Asian wide, emoji sequences, combining marks. Own tables, generated from Unicode data files checked into the repo.
- `wrapText`: word/char/truncate modes, wide-char aware, ANSI-agnostic (operates on styled segments, not escape strings).
- `bidi`: UAX#9 reordering for RTL runs, through L2 with mirroring reported as data; 100% conformance on BidiCharacterTest and BidiTest (Unicode 18.0.0). Wrapping still lays out in logical order; `frame/paint.ts` applies the reordering per painted line and drops X9-removed clusters (explicit formatting controls and standalone BN characters), so such zero-width characters do not reach the painted output.
- `tabstops`: tab expansion against stop columns.
- `sgr`: converting structured `TextStyle` into escape sequences.

**Unicode provenance (binding).** The recorded version is Unicode 18.0.0. `scripts/generate-unicode.mjs` is the only place in the repository allowed to fetch remote data: it downloads the Unicode Character Database files (`EastAsianWidth.txt`, `emoji/emoji-data.txt`, `extracted/DerivedGeneralCategory.txt`, `extracted/DerivedBidiClass.txt`, `BidiBrackets.txt` and `BidiMirroring.txt`) from `https://www.unicode.org/Public/18.0.0/ucd/` and writes a single generated table under `src/text/`. The generated file is checked in, carries the Unicode version and source URLs in its header, and changes only by a manual, reviewed commit that regenerates it (the generator script is added with the text slice). The generator writes source; it never executes fetched content. No runtime code fetches anything. Hand-editing the generated table is a violation: change the generator and regenerate.

#### 3. `layout/` — flex layout

A flexbox engine covering the subset `glyph` exposes: direction, wrap, grow/shrink/basis, alignment, justify, gaps, padding/margin/border, absolute positioning, min/max constraints, aspect ratio. Measure functions for leaf nodes. Layout is a pure function of the tree + available size.

We have deliberately removed Yoga. The `LayoutNode` interface stays as the seam so an alternative engine can be swapped in, but the default implementation lives in `layout/`.

#### 4. `dom/` and `renderer/`

- `dom/`: a plain mutable tree of elements and text nodes. Attributes and styles are typed. Mutations mark ancestors dirty.
- `renderer/`: the React reconciler host config (`createInstance`, `commitUpdate`, `prepareUpdate`, `appendChild`, ...). Nothing else in the codebase imports `react-reconciler` directly.

**Suspense and transitions (binding).** The renderer is synchronous by design: a terminal frame is committed in the same tick it is produced, so there is no off-screen paint phase to defer to. The transition/suspension host-config methods (`maySuspendCommit*`, `preloadInstance`, `startSuspendingCommit`, `suspendInstance`, `waitForCommitToBeReady`, ...) implement the immediate-admission semantics of a synchronous renderer: the commit is ready at once, preloading is a no-op because there is nothing to preload, and `Suspense` falls back only when a component actually suspends. These methods are written out explicitly and covered by tests that observe the rendered frame — not stubbed. If a future React version requires additional host methods, they are added here with the same rule: either real semantics with a test, or a typed refusal.

#### 5. `screen/` and `frame/`

- `screen/`: an interning cell grid (char pool, hyperlink pool, style pool), region blitting, row/column operations. Diffing produces patches, not strings.
- `frame/`: the value type handed to serialization. Screen → ANSI bytes happens here, with explicit cursor management and flicker control for resize/offscreen/clear. `frame/` also owns the `FrameDiagnostics` value handed to `onFrame`: phase timings (layout, render, diff, serialize, write), whether the frame was a full repaint and why (`resize`, `offscreen`, `clear`, `first-frame`), and patch/cell counts. It is data, not printed text; no debug flags or environment variables.
- `frame/paint.ts` is the DOM → Screen step: `paint(root: DOMElement, viewport: Size, cursor?: Cursor): Painted` runs layout, paints backgrounds, borders (all 9 styles, `borderSides`, `borderColors`, `borderDim`, `borderText`), styled text from `glyph-text` (wrapping/truncation via `layoutText`, hyperlinks, `noSelect`, content-box clipping), clips to the viewport, skips `display: none` subtrees, and returns the screen, the cursor unchanged and border-box rects for hit testing. An element with `overflow: hidden` or `overflow: scroll` clips its text and descendants per write to its padding box (a cluster that would straddle the clip edge is dropped whole, never a partial wide pair) and intersects its descendants' rects with the clip; fully clipped descendants paint nothing and have no rect. A clipped descendant's border is truncated from its real unclipped border box: sides and corners outside the clip are skipped and horizontal border lines are cut at the clip edge, never redrawn around the intersection. A `display: none` subtree paints nothing and has no rect. It is pure (no React, no serialization, no DOM mutation); `opaque` is accepted in the style type and currently ignored by paint. `contentOffsetY` is a paint-only shift (finite, floored, default 0, may be negative): a container paints in place while its children paint shifted up by that many rows against its fixed padding-box clip, with hit rects following the shifted, clipped children and no relayout.

#### 6. `input/`

- Key parser: legacy sequences and kitty keyboard protocol; modifiers, releases, repeats; terminal responses (DECRPM, DA, OSC 10/11) are routed to the querier, not to the app. Implemented in `parser.ts`/`scanner.ts`/`keys.ts`/`responses.ts`: streaming across chunk boundaries, bracketed paste, UTF-8, astral characters, SGR 1006 mouse, cursor-position reports, kitty text-as-codepoints and F1–F24, xterm modifyOtherKeys, legacy modified F1–F4 and shift-tab. `InputParser.pending` is true while the parser holds an incomplete sequence or open paste (including an incomplete UTF-8 tail), and false after a feed of complete input and after `flush()`/`reset()`.
- Mouse: SGR 1006 (press, drag, release, wheel, modifiers).
- `dispatcher`: routes normalized events to handlers; owns focus order, hit testing, selection state machine, and the text-selection model. Implemented in `dispatcher.ts`/`focus.ts`/`hit-test.ts`/`selection.ts`, with `Painted.rects` from `frame/` for hit testing. Handlers come from the DOM element's `handlers` attribute (opaque `DOMHandlers`, `HANDLER_NAMES` shared vocabulary in `src/dom/types.ts`; the DOM does not import `input`) through `defaultHandlerLookup` in `src/input/handlers.ts`. The renderer accepts `onClick`, `onKeyDown`, `onKeyDownCapture`, `onFocus`, `onFocusCapture`, `onBlur`, `onBlurCapture`, `onPaste`, `onPasteCapture`, `onMouseEnter`, `onMouseLeave`, `onWheel` on every host element and validates each value is a function before any write. `createDispatcher` uses `defaultHandlerLookup` unless an explicit `handlers` lookup replaces it. Wheel events bubble from the hit-tested element as `WheelEvent` (`wheel`, painted `col`/`row`, per-node `localCol`/`localRow`, conventional `delta`) with no focus or selection change; non-left buttons stay ignored.

#### 7. `components/` and `hooks/`

React-facing. Only these directories (and `renderer/` and `session.ts`) may use React. Components are function components; no `react/compiler-runtime` imports, no compiled output checked in. Colors are resolved at the component layer (`ColorValue = NamedColor | Color`, unknown names rejected); `text/` and `screen/` see only concrete values. `components` depends downward only and never imports `hooks`; `hooks` imports `components` through its `index.ts`. Neither layer touches `process`, `node:` builtins or timers.

**Public surface (`src/components/index.ts`).** Components: `Box` (layout props from `LayoutStyle`, `borderStyle`/`borderSides`/`borderText`/`borderColor(s)`/`borderDim`/`backgroundColor`/`opaque`/`noSelect`/`textWrap`/`contentOffsetY` (paint-only child shift), `tabIndex`, `autoFocus`, the 12 input handlers, `ref` as a React 19 ref-as-prop forwarding to the box's `DOMElement`, as on `ScrollBox`), `Text` (color/text-style props plus `wrap`), `Spacer` (`flexGrow`, default 1), `Newline` (a `\n` run inside text; accepts no props, so any prop including `children` throws `TypeError`), `Link` (`href` + text-style + handler props), `Button` (`onPress` on click and on a fresh Enter/Space key press while focused; key releases and auto-repeats are ignored; `tabIndex` defaults to 0), `ScrollBox` (`height` rows; renders only the visible window, clamped; its layout node is `overflow: hidden`, so a wrapped row taller than the window is clipped at the box's bottom edge and never paints over following siblings; Up/Down/PageUp/PageDown scroll on a fresh key press while focused; the user's input handlers are forwarded and a user `onKeyDown` that calls `preventDefault()` cancels the scroll; no wheel, no scroll offset), `AlternateScreen` (holds an alternate-screen claim on the terminal context for the whole mount; the claim switches the screen on and its release restores the previous live claim or the pre-mount state; the component writes no escape bytes), `ErrorOverview` (one `Text` row per element in a column Box, no `Newline` separators: title, `code`, one `caused by` row per link of the full cause chain with a cycle guard, `null`/`undefined` cause prints nothing, up to `maxFrames` (non-negative integer, default 6) parsed stack frames, optional source excerpts through `readSource?: (file) => string | undefined`, component stack). Error model: `GlyphError` (`code`, `message`, `cause`, `componentStack`), `parseStackFrames` (V8 and SpiderMonkey/JSC lines to `{file, line, column, function}`; the message line is never a frame and a JSC function name is one token with no whitespace or colon), `excerptFor` (pure excerpt window from injected source text with a default context of 2 lines above and below; `context` must be a non-negative integer; a throwing reader yields no excerpt; `\r` before `\n` is stripped; `EXCERPT_CONTEXT` is internal and not exported). Unknown component props throw `TypeError` before any host element is created, on every component including `Spacer`, `Newline`, `AlternateScreen` and `ErrorOverview`; an unknown border side in `borderColors` throws `TypeError` at the component layer (`resolveBorderColors`), while an unknown border side in `borderSides` is rejected by renderer prop validation (`renderer/props.ts`) when the host element receives the style. Every component maps to host elements only; no component is stateful except `ScrollBox` (offset) and `AlternateScreen` (claim lifecycle).

**Context contract (`src/components/contexts.ts`).** Six contexts default to `null`; consumers throw `glyph: <hook> must be used within a glyph app` when a provider is missing (`require-context.ts` holds the one required-context helper). A session (or a test fake) must supply:
- `AppContext`: `{exit(error?: Error)}`.
- `StdinContext`: `{stdin, isRawModeSupported, isRawModeEnabled, setRawMode(enabled), subscribe(listener) => unsubscribe}`; `subscribe` delivers normalized `InputEvent`s from the input layer.
- `StdoutContext`: `{stdout, write(data)}`.
- `SelectionContext`: `{text, hasSelection, clear()}`; a new value on every selection change.
- `TerminalContext`: `{viewport: Size, focus, subscribeFocus(listener), nextOrder(), title, claimTitle(title | null, order), cursor, claimCursor(cursor | null, order), tabStatus, claimTabStatus(status | null, order), searchHighlight, claimSearchHighlight(query | null, order), alternateScreen, claimAlternateScreen(active, order), subscribeMetrics(listener), getMetrics(element)}`. `getMetrics` returns the painted border-box `BoxMetrics` (`width`/`height`/`left`/`top`, absolute screen coordinates, zeros when clipped away or unmounted) from the same rects used for hit testing; `subscribeMetrics` fires after a paint only when some element's metrics changed, and an unchanged element keeps its cached metrics object. The session encodes OSC 0/2 (title), OSC 21337 (tab status), cursor visibility, alternate screen and search highlight; the contexts carry data only. Terminal state is multi-owner: each owner allocates a strictly increasing tree-position rank with `nextOrder()` during render and claims at that rank, so a mounted descendant's claim overrides its ancestor's (React runs the descendant's effect first, but the ancestor rendered first and holds the lower rank), a later sibling overrides an earlier one, and the highest live rank is the visible value. `claim.update(value)` changes only that claim, and `claim.release()` (idempotent, called on unmount) restores the highest remaining live claim's latest value or the pre-mount value. A visible value equal to the last published one is not republished. `createTerminalSlot(base, publish)` implements the ordered stack; both the session and the test fake use it.
- `TimingContext`: `{scheduleTimeout, cancelTimeout, scheduleInterval, cancelInterval, requestAnimationFrame, cancelAnimationFrame}`; hooks may not call timers directly, so `useInterval`/`useAnimationFrame` schedule through this context and the session supplies real timers (tests supply a manual clock). A delay passed to `scheduleTimeout` or `scheduleInterval` is a finite non-negative number (milliseconds; the session defines the granularity, tests map 0 to the smallest tick). `useInterval` validates its active delay at the hook boundary and throws `RangeError` for negative, NaN or infinite values before a timer is requested; `null` pauses.

**Hooks (`src/hooks/index.ts`).** `useInput(handler, {isActive?})` calls `handler(input, key)` with the README flags (`upArrow`, `downArrow`, `leftArrow`, `rightArrow`, `return`, `escape`, `tab`, `backspace`, `delete`, `pageUp`, `pageDown`, `home`, `end`, `insert`, `space`, `ctrl`, `shift`, `meta`, `super`, `name`, `eventType`); key releases and non-key events are ignored (auto-repeats are delivered with `eventType: 2`); while active it subscribes and holds raw mode when supported, releasing every acquired resource on unmount or `isActive: false` on every path (if subscribing throws, raw mode is released before the error propagates; if unsubscribing throws during cleanup, raw mode is released in a `finally`; if `setRawMode(true)` itself throws, raw mode was not acquired, so the error propagates and no compensating `setRawMode(false)` call is made); the latest handler runs through a ref without resubscribing. `useApp()`, `useStdin()`, `useSelection()`, `useHasSelection()` read their contexts. `useTerminalFocus()` subscribes to focus changes. `useTerminalTitle(title)`, `useDeclaredCursor(cursor | null)`, `useTabStatus(status | null)` and `useSearchHighlight(query | null)` each hold one claim on their terminal slot through `useTerminalClaim`: the value is set on mount, updated when it changes, and the claim is released on unmount, so a descendant overrides its ancestor, a later sibling overrides an earlier one, and unmounting the visible owner restores the previous live owner instead of clearing it; `useSearchHighlight` returns the session's `{query, matchCount} | null`. `useTerminalViewport()` returns `{width, height}`. `useBoxMetrics(ref)` returns the painted `BoxMetrics` of the `DOMElement` in a `RefObject<DOMElement | null>` (zeros until the first paint) through the terminal metrics subscription, rerendering only when the metrics change. `useInterval(callback, delayMs | null)` repeats through the timing context and throws `RangeError` for an invalid active delay. `useAnimationFrame(callback)` schedules one frame at a time and passes the frame timestamp. `toInputKey` is internal to `use-input.ts` and not exported from the hooks index; `useStdoutContext` is not exported until a `useStdout` hook exists.

**Errors (binding).** An error thrown by a component propagates to the root, where `session` catches it and hands a `GlyphError` — `code`, message, `cause`, component stack — to `ErrorOverview`. Stack frames for the overlay are parsed by an in-repo parser in `components/` (file, line, column, function); no `stack-utils`, no `code-excerpt`. `GlyphError` and the parser live next to `ErrorOverview` and are covered by tests. Because `node:` is confined to `session`, the session reads source files (with `node:fs`) and passes a `readSource` callback to `ErrorOverview`; without it, or when it throws, the overlay renders no excerpt and still renders the error.

#### 8. `session.ts` — the only stateful boundary

Owns `stdin`/`stdout`/`stderr` handles, lifecycle (`render`, `createRoot`, `unmount`, `waitUntilExit`), the enter/alternate screen, and cursor visibility. Every async operation has a cancellation path; every stream listener added in `mount` is removed in `unmount`.

**Session contract (as shipped).** `src/session.ts` is the only module importing `node:` builtins (`node:fs` for `ErrorOverview` source excerpts, `node:path`/`node:url` to resolve frame paths, `node:util` for `patchConsole` formatting) and `process`; like `renderer/`, `components/` and `hooks/`, it may use React (the contract linter admits `session` in `REACT_LAYERS`). Public surface exported from `src/index.ts`: `render(element, options?) → Instance`, `createRoot(options?) → Root` (`render`, `unmount`, `waitUntilExit`); `Instance` is `{rerender, unmount, waitUntilExit}`. `Options` is `{stdout?, stdin?, stderr?, exitOnCtrlC?, patchConsole?, onFrame?}` with structural stream handles (`StdinStream`, `StdoutStream`, `StderrStream`; `process.stdin`/`stdout`/`stderr` satisfy them) and fixed defaults: `exitOnCtrlC: true`, `patchConsole: false`, viewport `80x24` when `stdout.columns`/`rows` are absent or non-positive. No other option exists. Lifecycle: the first `render` attaches the stdin `data` listener, the stdout `resize` listener, calls `stdin.resume()` when present and installs the console patch when requested; if any attach step throws, every earlier step is rolled back (listeners removed, `pause` if resumed, every console method already patched restored to its exact original) and `started` stays false, so a retry attaches everything and the original error propagates. `dispose` runs on `unmount`, on `useApp().exit` and on Ctrl+C, is idempotent, and every step is fault-isolated: unmounting the React root, removing both listeners, calling `stdin.pause()`, cancelling every `TimingContext` timer and the pending-input disambiguation timer, restoring the console methods, leaving raw mode through the last holder, writing the resets for any live title/tab-status/alternate-screen and `CSI ?25h`, clearing input subscriptions and resetting the parser are each best-effort, a failure is written to `stderr` (and ignored only if `stderr` itself throws) and never stops later steps; `waitUntilExit` resolves in a `finally` exactly once. `exit(error)` writes the error to `stderr` in a `try` and disposes in the matching `finally`, so a failing `stderr.write` cannot leave the session alive; an error passed to `exit(error)` is not rethrown. A second `render` after unmount throws; `exit` after the first request is a no-op. Frames: every commit sets a paint request. A commit driven by the session's own drive (render, input, timers) settles on the same stack: pending sync flush, auto-focus and paint in a flag-driven loop that drains until no work remains (each iteration commits once; there is no artificial bound beyond the renderer's own settle bound) and never paints re-entrantly. A commit driven by React's own scheduler (an async state update) has not run its passive effects yet, so it schedules one microtask that flushes the root and paints; effects therefore make their terminal claims before the frame. `paintOnce` calls `paint(root, viewport, declaredCursor ?? hidden)`, `planFrame`, `serializeFrame`, writes the serialized bytes only when the plan has patches, records the frame as the diff base, refreshes selection, search match and painted-metrics state (`publishMetrics` notifies metrics subscribers only when a painted rect changed, synchronously after the frame write), and then calls `onFrame` with `frameDiagnostics` (`clearReason` derived from the patch list; `timings.layout` is `0` because `paint` runs layout internally and the paint span is reported as `render`). A plan with no patches writes nothing and reports no frame. A failed frame write is reported to `stderr`, drops the diff base so the next frame is a full repaint, and does not escape the settle loop; a throwing `onFrame` is reported to `stderr` after the frame was written and does not escape the settle loop or corrupt session state. `StdoutContext.write(data)` writes directly to stdout and invalidates the diff base, so the next frame is a full repaint. Input: stdin chunks feed `createInputParser`; after a chunk that leaves the parser with `pending` input, one 50 ms pending-input disambiguation timer is armed (the conventional xterm-style delay); the next chunk or dispose cancels it, and at the timeout `parser.flush()` dispatches the resolved events through the same path, including a lone Escape as a key press. A sequence split across chunks within the window stays a sequence; after the window the traditional tradeoff is Escape followed by the remaining bytes as literal text. Each decoded event is dispatched inside `root.discreteUpdates`, so state updates commit before the chunk returns; key, mouse, paste and focus responses are routed through the dispatcher and then delivered to `StdinContext.subscribe` listeners; Ctrl+C (`KeyEvent` text `c`, ctrl, press or repeat) exits before dispatch when `exitOnCtrlC` is on; remaining events of the same chunk are dropped after an exit request. Terminal state: the five slots are `createTerminalSlot` instances sharing one rank counter (`nextOrder()`); title writes `OSC 2 ; text ST`, tab status writes `OSC 21337` with each field as set (`#rrggbb` for colors) or cleared, search highlight is the session's `{query, matchCount}` computed over the painted screen text (non-overlapping literal occurrences), the alternate-screen flag writes `CSI ?1049h`/`CSI ?1049l` and resets the diff base so the next frame is a full repaint, and the declared cursor is the frame cursor. Title, tab-status text and alternate-screen transitions happen at slot publish time and before the settle request, so no frame lands on the old screen; control bytes are stripped from title and tab text and `\`/`;` escaped in tab values. Errors: an uncaught React error is wrapped in `GlyphError` with code `GLYPH_RENDER_ERROR`, message, the original as `cause` and the component stack, and its stack copied when it is an Error; the session renders `ErrorOverview` with `readSource` backed by `node:fs` (`file://` URLs converted; unreadable or malformed paths yield no excerpt) and stays mounted with its listeners. A failure while building or rendering the overlay is reported to `stderr` and never recurses; an error arriving while the overlay is already being built (`handlingError`) also goes to `stderr`. Timing: `scheduleTimeout`/`scheduleInterval` validate a finite non-negative delay first, then return a fresh unregistered handle without touching the real timer API when the session is disposed, so nothing keeps the process alive; live timers are cancelled on dispose. `requestAnimationFrame` is a 16 ms timer; timer callbacks run inside `root.discreteUpdates`. `patchConsole` covers `console.log`, `info`, `warn`, `error` and `debug` only: each is formatted with `util.format`, written to stdout, invalidates the diff base and forces a full repaint; the other console methods (`trace`, `dir`, `table`, `count`, `assert`, ...) are not patched. Console methods are restored on dispose and delegated to the original after it.

## Public API

The API is designed fresh — not source-compatible with `ink`. Migration mapping lives in `README.md`. Anything exported from `src/index.ts` is stable; anything else is internal and may change without notice. The build (`tsconfig.build.json`, `declaration: true` under the same strictness, `rewriteRelativeImportExtensions`) emits `dist/*.d.ts` beside the JS, and `package.json` wires them through `"types"` and `exports["."].types`; `emitDeclarationOnly` is not used (it would suppress the JS in the single build pass) and declaration maps are not emitted (their sources are not shipped, `files: ["dist"]`).

## Dependencies

Allowed at runtime: the React runtime only, as **peer** dependencies — `react` and `react-reconciler` (which depends on `scheduler`; both are allowlisted). No `dependencies` field in `package.json` is allowed; the published package must install nothing.

Dev-time allowed: `typescript`, `@types/node`, `@types/react`, `@types/react-reconciler`, `react`, `react-reconciler` (for tests). Version ranges are never used in `package.json`; `peerDependencies` carry the supported range (`react`, `react-reconciler`), every installed version is exact, and the lockfile pins the full graph.

If a need looks like "just use a library", the answer is to implement it in `src/` with a test.

### Supply-chain invariant

`npm run audit:deps` proves, on every run and before publish, that:

1. the lockfile graph equals the reviewed set — adding any package fails the audit until `scripts/audit-deps.mjs` is edited in the same commit;
2. every package resolves to `https://registry.npmjs.org/` and carries a `sha512` integrity hash;
3. no package has an install script (`hasInstallScript`), optional dependencies, bundled dependencies, or a nested `node_modules/` copy;
4. every package's own dependencies are already in the allowlist — no transitive surprise can enter.

This is reinforced by repository settings: `.npmrc` sets `ignore-scripts=true` (a compromised package's `postinstall` never executes) and `save-exact=true`; `publishConfig` sets `provenance: true` so the published tarball is tied to this repository and commit. `prepublishOnly` runs the audit, typecheck, tests, and build — nothing is published from an unverified tree.

Do not add scripts that shell out to remote resources, and do not fetch tarballs directly. A new package is a reviewed change to the allowlist with a one-line reason, not an `npm install`. The one sanctioned remote fetch is `scripts/generate-unicode.mjs` (see `text/`): it runs manually, writes only a checked-in source file, and is the reason the supply-chain rule says "no remote fetch at runtime or in scripts other than the Unicode generator".

### Runtime floor and CI

Node >= 22. `engines.node` is `>=22`, TypeScript target is ES2023, tests run through Node's built-in type stripping and `node:test` without a build step. The GitHub Actions workflow `.github/workflows/ci.yml` runs `npm ci --ignore-scripts`, `npm run audit:deps`, `npm audit --omit=optional`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm pack --dry-run`. `main` is protected: no force-push, required review, required status check. Dependency updates arrive only through the reviewed allowlist.

Notable replacements already decided:

| Need | Replaced package | Goes to |
|---|---|---|
| ANSI tokenizing / diffing | `@alcalzone/ansi-tokenize` | `termio/`, `text/sgr.ts` |
| Colors | `chalk`, `colorize` | `text/sgr.ts` |
| Text width, wrapping | `string-width`, `get-east-asian-width`, `emoji-regex`, `wrap-ansi`, `slice-ansi` | `text/` |
| Bidi | `bidi-js` | `text/bidi.ts` |
| Layout | Yoga (`src/native-ts/yoga-layout`) | `layout/` |
| Key parsing helpers | `parse-keypress` (inherited) | `input/` |
| Misc | `lodash-es`, `signal-exit`, `stack-utils`, `cli-boxes`, `code-excerpt`, `indent-string`, `type-fest`, `usehooks-ts`, `semver`, `supports-hyperlinks` | inlined where needed |

## Non-goals

- Compatibility with `ink`'s public API.
- Supporting old `src/*` host internals.
- A JSX transform, Babel plugin, or build-time codegen in the shipped package.

## Testing

- **Golden tests are the primary specification.** For `termio`, `screen`, `frame`: input bytes/actions → exact output `Patch[]` or byte stream. Expectations under roughly 20 lines are inline literals in the test body; full-screen frames and byte streams live as committed human-readable files in `test/golden/` with input and expected output in separate files. There is no auto-update flag or snapshot-rewriting script: a fixture changes only by a human editing it, and that diff is the review.
- Unit tests for pure functions (width, wrap, bidi, layout, key parsing).
- Integration tests drive the session against a fake stream pair and assert the byte stream.
- A change to rendering behavior must include a golden fixture diff or a new fixture.
- Concurrency-sensitive code (session lifecycle, stream listeners) must be tested for cancellation and error paths.

Commands: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.

Also, whatever is claimed about `glyph` here must be true in the code. The clean code contract in [AGENTS.md](./AGENTS.md) is binding: no workarounds, no compatibility shims, no special cases, and no dependency outside the React runtime.

## Code conventions

- **English only** for code, comments, identifiers, commit messages, docs.
- TypeScript strict. No `any` in exported signatures. No non-null assertions on values that can legitimately be absent.
- Write the *why* in comments. File-level doc comments describe invariants.
- Errors: propagate with context; never swallow. Malformed terminal input is an expected error and is converted into an error action, not thrown.
- No dead code, no commented-out code, no TODOs without an owner and a trigger.
- File-naming: `kebab-case.ts`; React components `PascalCase.tsx`; one primary export per file.

## Migration plan

Rewrite bottom-up in vertical slices, each with tests before the next begins:

1. `termio/` — parser + SGR/CSI/OSC/DEC/ESC + golden tests.
2. `text/` — width, wrap, bidi, tabs, SGR emission. **Done.**
3. `layout/` — flex engine. **Done.**
4. `dom/` + `renderer/` — tree and reconciler host config. **Done.**
5. `screen/` + `frame/` — grid, diff, serializer, DOM → screen paint. **Done.**
6. `input/` — keys, mouse, dispatcher, focus, selection, hit-test, event-handler props. **Done.**
7. `components/` + `hooks/` — React components, session contexts, `GlyphError`, stack parser, `ErrorOverview`, hooks. **Done.**
8. `session.ts` + `index.ts`. **Done and reviewed (task 0004 closed).**
9. Port golden expectations from `ink-proprietarnii` (`render-node-to-output`, `log-update`, `screen`) and compare frame-for-frame where behavior is intentionally identical. **Two frame fixtures done (`test/golden/`); session byte-stream fixtures remain.**

The reference implementation in `../ink-proprietarnii/` is read-only during this work. It is a specification of behavior, not source to copy or import.

## Git: atomic commits

History is part of the specification. Each commit is one self-contained, reviewable change, and the history tells the same story as the architecture.

- **One commit, one reason.** A commit changes one thing: one layer, one behavior, one document. Do not mix unrelated edits. If the message needs "and", split the commit.
- **Each commit leaves the tree working.** `npm run typecheck` and `npm test` pass at every commit. Never commit code that only compiles together with a later commit.
- **Structure before body.** When a slice adds a new module, the first commit is the public types and the empty/minimal implementation, the next commits add behavior with tests, the last wires it into consumers. A commit that only adds a test for existing behavior is valid on its own.
- **Tests travel with the behavior.** The commit that introduces a behavior includes the test proving it. A test is never committed in a separate commit after the code it tests.
- **Message format.** Imperative mood, English, no scope prefixes longer than the layer name: `termio: parse OSC 8 hyperlinks with params`, `text: wrap wide characters at column boundaries`, `docs: define the clean code contract`. Body, when present, states the invariant proven and why the change is needed — not a restatement of the diff.
- **No work-in-progress commits.** No `wip`, `fixup`, `tmp`, or "to be cleaned up" in a message or in the tree. Fixups are squashed before a slice is reported done.
- **Generated and vendored files are separate.** Generated tables (Unicode data), lockfile updates, and config changes go in their own commits, never folded into a behavior change.
- **Before committing:** `git diff --staged --stat` lists only what the message claims, and `git status` shows nothing unexpected left behind.

## What is deliberately not carried over

The audit in `../ink-proprietarnii/РАЗБОР.md` records defects of the reference that are not glyph's inheritance. Each one maps to the rule it violates:

| Reference artifact | Evidence | Contract rule |
|---|---|---|
| Build output checked in: `react/compiler-runtime` (`_c`, `$[i]`) in 12 components, inline source maps in 17 files | `РАЗБОР.md` §8.2 | Components are source, only |
| Host imports that do not exist in the repo: 30 import statements across 17 files from 19 distinct `src/*`, `../utils/*`, `../../bootstrap/*` specifiers | `РАЗБОР.md` §7.2 | No coupling to a host application; `glyph` is self-contained |
| Empty stubs in public surface: `PasteEvent`, `ResizeEvent`; `hideCursor()`/`showCursor()` return `''` | `РАЗБОР.md` §8.3–8.4 | No dead or fake API; a type exists only when it has behavior and a test |
| `YogaLayoutNode.calculateLayout(width, _height)` ignores the height argument | `РАЗБОР.md` §8.5 | No ignored parameters; layout is a function of both axes |
| Product-specific constants (`CLAUDE_CODE_*`, `HelpV2`, `useVirtualScroll`, host log paths in comments) | `РАЗБОР.md` §8.6–8.7 | `glyph` knows nothing about its consumer |
| `@ts-expect-error` / `as unknown as` and global `eslint-disable` | `РАЗБОР.md` §8.9 | Type checker is never silenced |
| Module-level mutable state: 20+ `let` bindings in `render-node-to-output.ts`, `render-to-screen.ts`, `terminal.ts`, `reconciler.ts`, `node-cache.ts`, `terminal-focus-state.ts`, `bidi.ts`, `termio/osc.ts` | `РАЗБОР.md` §8.10 | State is explicit and owned; no module-level mutable state |
| `TODO` without owner or trigger, comments narrating the old codebase | `РАЗБОР.md` §8.8 | No unowned TODOs; comments state why |

The size of the reference is a specification to mine, not a target to match: glyph is free to be smaller where the old design forced duplication.

## Decisions

Open decisions were resolved in [`docs/decisions.md`](./docs/decisions.md) and their binding outcomes are stated in the sections above: the React runtime peer set (D1), Unicode 18.0.0 generator provenance (D2), synchronous Suspense/transition semantics (D3), Node >= 22 (D4), CI when the remote exists (D5), `GlyphError` + stack parser + `FrameDiagnostics` (D6), the golden fixture policy (D7), and the dependency-free contract linter (D8). The contract rules were extracted to `argon-oss/spinel` (public; `scripts/lint.mjs` was its seed): `spinel.config.json` is the authoritative configuration, `scripts/lint.mjs` stays the CI runner until spinel is published, and `scripts/lint-parity.mjs` checks the two agree when a sibling checkout is present. Changing a decision means editing both files in the same commit.
