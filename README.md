# glyph

A terminal UI engine for React with a single runtime: `react` and its host-config reconciler `react-reconciler`.

`glyph` renders React trees to terminal screens. It contains its own ANSI/VT parser, grapheme-aware text measurement and wrapping, bidi, flex layout, cell-grid screen model, diffing, and serialization. No `chalk`, no `wrap-ansi`, no `bidi-js`, no Yoga — the terminal engine is the library.

> **Status:** early: the engine layers (`termio`, `text`, `layout`, `dom`, `renderer`, `screen`, `frame`) are built and reviewed; `input`, `components`, `hooks` and the session are in progress. The architecture is defined in [AGENTS.md](./AGENTS.md); the implementation is in progress and the API below is the target surface.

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

## API surface (target)

### Session

- `render(element, options?) → Instance`
- `createRoot(options?) → Root` with `render`, `unmount`, `waitUntilExit`
- `Instance`: `rerender`, `unmount`, `waitUntilExit`

Options: `stdout`, `stdin`, `stderr`, `exitOnCtrlC`, `patchConsole`, `onFrame`.

### Components

`Box` · `Text` · `ScrollBox` · `Button` · `Link` · `Spacer` · `Newline` · `AlternateScreen` · `ErrorOverview`

### Hooks

`useInput` · `useApp` · `useStdin` · `useSelection` · `useHasSelection` · `useTerminalFocus` · `useTerminalTitle` · `useTerminalViewport` · `useDeclaredCursor` · `useInterval` · `useAnimationFrame` · `useTabStatus` · `useSearchHighlight`

### Events

Normalized `KeyEvent`, `MouseEvent` (click, release, wheel, modifiers), `PasteEvent`, `ResizeEvent`, `FocusEvent`, `TerminalFocusEvent`.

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
  renderer/   React host config on react-reconciler (the only layer that imports React)
  screen/     interned cell grid, region ops, patch diffing
  frame/      clear decisions, frame planning, ANSI serialization, diagnostics
  input/      key/mouse/paste/response parsers (dispatcher, focus, selection in progress)
  components/ React components (in progress)
  hooks/      React hooks (in progress)
  session.ts  the single stateful boundary (in progress)
test/         mirrors src/; test/golden holds byte fixtures
docs/         architectural decisions and agent briefs
```

Only `react`, `react-reconciler` (peer) and its transitive `scheduler` are needed at runtime; see [Supply chain](#supply-chain).

## Development

```sh
npm install
npm run audit:deps   # supply-chain invariant: pinned, allowlisted, script-free graph
npm test             # unit + golden tests
npm run typecheck
npm run lint         # contract linter (scripts/lint.mjs, no dependencies)
npm run build
```

Golden fixtures in `test/golden/` are the behavioral specification: input actions/bytes → expected output patches/bytes.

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

## License

[Apache License 2.0](./LICENSE). Copyright 2026 Argon OSS.

## Brand assets

Organization brand assets are served from [`argon-cdn`](https://github.com/argon-oss/argon-cdn) through jsDelivr; the site is dark-only and uses the dark avatar `https://cdn.jsdelivr.net/gh/argon-oss/argon-cdn@v2/avatar/avatar-dark.png` (both `avatar-dark.png` and `avatar-light.png` live in argon-cdn for light surfaces).
