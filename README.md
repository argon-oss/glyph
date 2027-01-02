# glyph

A terminal UI engine for React with a single runtime: `react` and its host-config reconciler `react-reconciler`.

`glyph` renders React trees to terminal screens. It contains its own ANSI/VT parser, grapheme-aware text measurement and wrapping, flex layout, cell-grid screen model, DOM → screen painting, diffing, serialization and input parsers. No `chalk`, no `wrap-ansi`, no `string-width`, no Yoga — the terminal engine is the library. Bidi reordering (UAX#9) is implemented in the text layer and applied by paint, which drops removed formatting and zero-width bidi controls.

> **Status:** implementation complete and reviewed, pre-release. All layers are implemented: `termio`, `text`, `layout`, `dom`, `renderer`, `screen`, `frame` (including DOM → screen `paint`), `input` (parsers, dispatcher, focus, hit-test, selection, event-handler props), `components` (Box, Text, ScrollBox, Button, Link, Spacer, Newline, AlternateScreen, ErrorOverview, `GlyphError`, stack-frame parser, session contexts, terminal claims), `hooks` (useInput, useApp, useStdin, useSelection, useHasSelection, useTerminalFocus, useTerminalTitle, useTerminalViewport, useDeclaredCursor, useInterval, useAnimationFrame, useTabStatus, useSearchHighlight, useBoxMetrics) and the session (`render`, `createRoot`, `Instance`, `Root`, `Options`) exposed through `src/index.ts`; the components and hooks were reviewed clean (task 0003 closed) and the session (task 0004) was reviewed clean after two rounds (closed). Two runnable demos ship in `examples/` (`npm run demo`, `npm run demo:agent`). The package is not published to npm yet. The architecture is defined in [AGENTS.md](./AGENTS.md).

## Why

Terminal UIs in Node are usually a stack of a dozen single-purpose packages, each with its own idea of how to measure a grapheme. `glyph` treats the terminal as a system — input bytes, grid, layout, output bytes — and owns the whole loop under one set of invariants:

- **One runtime.** `react` + `react-reconciler` (and its one transitive `scheduler`). Nothing else at runtime.
- **Semantic terminal model.** The parser produces actions (styles, cursor, erase, links, modes), not regex-stripped strings.
- **Grid, not strings.** Frames are cell grids with interned characters, hyperlinks, and styles; diffs are patches.
- **No host coupling.** No imports from any application's internal `src/*` modules, no process-global state.

## Install

```sh
npm install @argon-oss/glyph
```

Requires Node.js 22+ and a terminal with ANSI support.

## Usage

```tsx
import React, {useState} from 'react';
import {render, Box, Text, useInput} from '@argon-oss/glyph';

function Counter() {
	const [count, setCount] = useState(0);

	useInput((input, key) => {
		if (key.upArrow) setCount(c => c + 1);
		if (key.downArrow) setCount(c => c - 1);
		if (input === 'q') process.exit(0);
	});

	return (
		<Box borderStyle="round" paddingX={1} gap={1}>
			<Text bold color="cyan">count</Text>
			<Text>{count}</Text>
		</Box>
	);
}

render(<Counter />);
```

Lifecycle API:

```ts
import {createRoot} from '@argon-oss/glyph';

const root = createRoot({stdout: process.stdout, stdin: process.stdin});
root.render(<App />);
// later
root.unmount();
```

Two complete, runnable examples live in `examples/`: [`examples/todo.ts`](./examples/todo.ts)
— a small todo list (arrows, space to toggle, `a` to add with a text draft, `d` to delete,
`c` to clear done, `q` to quit), run with `npm run demo` — and
[`examples/agent.ts`](./examples/agent.ts) — a mock coding-agent CLI in the style of Claude
Code (alternate screen, transcript with scrolling, spinner while a turn runs, `Esc` to cancel
or clear, `Ctrl+D` to quit), run with `npm run demo:agent`. Both run in a real terminal after
cloning the repository; the agent example has no model, filesystem or command execution.

## API surface

### Session

- `render(element, options?) → Instance`
- `createRoot(options?) → Root` with `render`, `unmount`, `waitUntilExit`
- `Instance`: `rerender`, `unmount`, `waitUntilExit`

Options: `stdout`, `stdin`, `stderr` (structural stream handles defaulting to the process streams), `exitOnCtrlC` (default `true`: Ctrl+C input exits before reaching the app), `patchConsole` (default `false`: route `console.log`, `info`, `warn`, `error` and `debug` through the session and force a full repaint; other console methods are not patched), `onFrame` (called with `FrameDiagnostics` for every emitted frame). The viewport comes from `stdout.columns`/`rows` (`80x24` when absent) and follows `resize` events. The first `render` attaches the stdin and resize listeners; unmount, `useApp().exit` and Ctrl+C remove them, cancel timers, release raw mode and resolve `waitUntilExit` once. An uncaught component error replaces the tree with `ErrorOverview` (source excerpts read with `node:fs`) and keeps the session alive; `exit(error)` writes the error to `stderr`.

### Components

`Box` · `Text` · `ScrollBox` · `Button` · `Link` · `Spacer` · `Newline` · `AlternateScreen` · `ErrorOverview` (plus `GlyphError`, `parseStackFrames` and the session contexts). `Box` and `ScrollBox` accept a React 19 `ref` as a prop, which receives the element's `DOMElement`. `Box` also accepts `contentOffsetY`, a paint-only row shift of its children against its fixed clip (positive moves children up; layout and hit rects follow the shifted paint). Implemented in `src/components/`; `Button` activates on click and on a fresh Enter/Space key press while focused (key releases and repeats are ignored); `ScrollBox` renders only the visible row window, clips wrapped rows at its bottom edge through the frame's `overflow: hidden` clip, and scrolls with Up/Down/PageUp/PageDown while focused, forwarding the other input handlers; `AlternateScreen` claims the alternate screen on the terminal context, which owns the escape bytes and orders claims by tree position; `ErrorOverview` paints one row per element and walks the full cause chain.

### Hooks

`useInput` · `useApp` · `useStdin` · `useSelection` · `useHasSelection` · `useTerminalFocus` · `useTerminalTitle` · `useTerminalViewport` · `useDeclaredCursor` · `useInterval` · `useAnimationFrame` · `useTabStatus` · `useSearchHighlight` · `useBoxMetrics` (painted `{width, height, left, top}` of a `Box` ref, zeros until the first paint, rerendering only on change). Implemented in `src/hooks/`; each reads a context supplied by the session, and a missing provider throws `glyph: <hook> must be used within a glyph app`. Terminal-state hooks hold claims ordered by tree position, so a descendant overrides its ancestor, a later sibling overrides an earlier one, and unmounting the visible owner restores the previous owner instead of clearing state; `useInterval` throws `RangeError` for a negative, NaN or infinite delay. Timers go through a `TimingContext`, never directly. The stdout context's `write(data)` writes directly to the output stream and invalidates the diff base, so the next frame is a full repaint.

### Events

Normalized input events: `KeyEvent`, `MouseEvent` (press, release, drag, move, wheel, modifiers), `PasteEvent` and `TerminalResponse` (focus in/out, cursor-position and other replies), exported as `InputEvent`. Application-level handler events are `ClickEvent`, `KeyboardEvent`, `FocusEvent` (focus/blur), `InputPasteEvent` and `WheelEvent`; the handler props (`onClick`, `onKeyDown[Capture]`, `onFocus[Capture]`, `onBlur[Capture]`, `onPaste[Capture]`, `onMouseEnter`, `onMouseLeave`, `onWheel`) are accepted on every host element and read by the dispatcher's default lookup. `onWheel` bubbles from the hit-tested element with its direction, painted and local coordinates and conventional `delta` (-3/+3 rows per tick), and changes neither focus nor selection. There is no `ResizeEvent` or `TerminalFocusEvent` type: resizes arrive as stdout `resize` events and change `useTerminalViewport()`, and terminal focus changes arrive as focus responses through `useTerminalFocus()`.

## Architecture

Layers, bottom-up:

```
termio → text → layout → dom/renderer → screen/frame → input → components/hooks → session
```

Each layer depends only on the ones before it. See [AGENTS.md](./AGENTS.md) for the invariants and ownership of every directory.

## Repository layout

```
src/
  termio/     ANSI/VT parser and terminal style values
  text/       grapheme-aware measurement, wrapping, SGR emission, Unicode tables
  layout/     flex layout engine
  dom/        the tree behind React elements: styles, attributes, dirty tracking, text flattening
  renderer/   React host config on react-reconciler (the only layer that imports react-reconciler)
  screen/     interned cell grid, region ops, patch diffing
  frame/      clear decisions, frame planning, ANSI serialization, diagnostics
  input/      key/mouse/paste/response parsers, dispatcher, focus, hit-test, selection, handler props
  components/ React components, session contexts, terminal claims, GlyphError, stack-frame parser, ErrorOverview
  hooks/      React hooks over the contexts (input, selection, terminal, timing)
  session.ts  the single stateful boundary: streams, raw mode, input dispatch, frame loop, terminal state, error boundary
  index.ts    public API surface (the only package entry)
examples/     runnable demo apps (todo.ts, agent.ts)
scripts/      audit-deps.mjs, lint.mjs (dependency-free contract linter), lint-parity.mjs (spinel parity check), generate-unicode.mjs
test/         mirrors src/; test/golden holds byte fixtures
docs/         architectural decisions and agent briefs
```

The project website pages live in [`argon-oss/argon-oss.github.io`](https://github.com/argon-oss/argon-oss.github.io) under `glyph/`; this repository holds the library sources only.

Only `react`, `react-reconciler` (peer) and its transitive `scheduler` are needed at runtime; see [Supply chain](#supply-chain).

## Development

```sh
npm install
npm run audit:deps   # supply-chain invariant: pinned, allowlisted, script-free graph
npm test             # unit + golden tests
npm run typecheck
npm run lint         # contract linter (scripts/lint.mjs + spinel parity check, no dependencies)
npm run build              # emits dist/*.js plus dist/*.d.ts declarations (exports.types)
npm run generate:unicode   # regenerate src/text/unicode-data.ts (manual, reviewed)
```

Golden fixtures in `test/golden/` are the behavioral specification: input actions/bytes → expected output patches/bytes. The static contract checks are split between the type checker (`tsconfig.json` enables `noUnusedLocals`, `noUnusedParameters`, `allowUnreachableCode: false`) and `npm run lint` (see [AGENTS.md](./AGENTS.md) and `docs/decisions.md` D8). The lint rules are maintained in `argon-oss/spinel` and `spinel.config.json` is the authoritative configuration; until spinel is published to npm, `scripts/lint.mjs` runs in CI and `scripts/lint-parity.mjs` verifies parity against a sibling `../spinel` checkout when present.

## Differences from ink

`glyph` is not a drop-in replacement for `ink`; its API is designed fresh. The main changes:

| ink | glyph |
|---|---|
| ANSI strings are styled via `chalk` before layout | styles are structured values carried through layout and serialized once |
| `wrap-ansi`, `string-width`, `slice-ansi` | built-in grapheme-aware text engine |
| Yoga (`yoga-layout`) | own flex layout engine behind the same measure/child interface |
| key parsing from `parse-keypress` | own kitty + legacy key parser and mouse decoder |
| screen diffing on strings | interned cell grid with patch diffs |

## Supply chain

`glyph` ships zero runtime dependencies: `react` and `react-reconciler` are peers, and the installed graph is nine packages (the React runtime, its types, and TypeScript). Every package is exact-pinned, registry-only, integrity-hashed, and free of install scripts. `npm run audit:deps` fails if any of those conditions stops holding, and `prepublishOnly` runs it before every publish. Adding a dependency is a reviewed edit to the allowlist in `scripts/audit-deps.mjs`, not an `npm install`.

CI runs `npm ci --ignore-scripts`, `npm run audit:deps`, `npm audit --omit=optional`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` and `npm pack --dry-run` on every push and pull request; `main` is protected and requires the `ci` check.

## License

[Apache License 2.0](./LICENSE). Copyright 2026 Argon OSS.

## Brand assets

Organization brand assets are served from [`argon-cdn`](https://github.com/argon-oss/argon-cdn) through jsDelivr; the site is dark-only and uses the dark avatar `https://cdn.jsdelivr.net/gh/argon-oss/argon-cdn@v2/avatar/avatar-dark.png` (both `avatar-dark.png` and `avatar-light.png` live in argon-cdn for light surfaces). The project pages live in [`argon-oss/argon-oss.github.io`](https://github.com/argon-oss/argon-oss.github.io) under `glyph/` and load the shared stylesheet and favicon set pinned to `argon-cdn@v3` (`@v3/design/argon.css` and `@v3/favicon/`), enforced there by `sh scripts/check-site.sh` over all pages.
