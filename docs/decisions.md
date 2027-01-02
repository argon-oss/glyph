# Decisions

Architectural decisions that were open during design and are now resolved. The reasoning is kept here; the binding outcome is stated in [`AGENTS.md`](../AGENTS.md). A later change to a decision edits this file and the binding section together, in the same commit.

The common rationale: `glyph` is written from scratch for **independence and control**, not as an exercise. Owning the whole loop (parser, text measurement, layout, screen, input, serialization) means a terminal quirk is fixed in this repository and the package does not inherit a tree of hundreds of transitive packages. Independence is about who can change the behavior, not about refusing the React runtime itself.

**Status (2027-01-01):** implemented: `termio`, `text` (including full UAX #9 bidi, Unicode 18.0.0 conformance), `layout`, `dom`, `renderer`, `screen`, `frame` (model, plan, serialize, diagnostics, paint with overflow clipping), `input` (parsers, dispatcher, focus, hit-test, selection, event-handler props), `components` (Box, Text, ScrollBox, Button, Link, Spacer, Newline, AlternateScreen, ErrorOverview, `GlyphError`, stack-frame parser, session contexts, terminal claims), `hooks` (useInput, useApp, useStdin, useSelection, useHasSelection, useTerminalFocus, useTerminalTitle, useTerminalViewport, useDeclaredCursor, useInterval, useAnimationFrame, useTabStatus, useSearchHighlight) and `session.ts` + `src/index.ts` (task 0004 closed after two review rounds); task 0003 is closed (components and hooks reviewed clean after two fix rounds). Verification of this tree (2027-01-01): `npm test` passes 968 tests in 71 test files, `npm run typecheck`, `npm run lint` (182 files checked, no problems), `npm run build` and `npm run audit:deps` pass. The project site pages moved to `argon-oss/argon-oss.github.io` under `glyph/` and are guarded there by `scripts/check-site.sh` (9 pages across the organization site). Paint drops clusters removed by X9 (explicit formatting controls and standalone BN characters), so they do not reach the painted output.

---

## D1. `react-reconciler` is part of the React runtime — accepted

**Blocks:** `renderer/` (slice 4), `session.ts`.

Peer dependencies are `react` and `react-reconciler`. `react-reconciler` pulls one transitive package, `scheduler`, which has no dependencies of its own. Both are allowlisted in `scripts/audit-deps.mjs` with a one-line reason and remain covered by the supply-chain audit (registry-pinned, sha512, no install scripts).

**Why:** React's component model cannot be reimplemented without reimplementing React. A second reconciler would be more code, fewer working React features, and a dependency on React internals disguised as independence. The React runtime is `react` + the host-config reconciler that plugs our tree into it; that pair is the unit the "one dependency" principle is about. Everything outside that pair — parser, text, layout, screen, frame, input, serialization — stays in this repository.

## D2. Unicode data provenance — accepted

**Blocks:** `text/` (slice 2).

Unicode 18.0.0 is the recorded version. `scripts/generate-unicode.mjs` is the single place allowed to fetch remote data: it downloads the Unicode Character Database files (`EastAsianWidth.txt`, `emoji/emoji-data.txt`, and the grapheme/width property files the text layer needs) from `https://www.unicode.org/Public/18.0.0/ucd/` and writes a generated TypeScript table under `src/text/`. The generated file is checked in, starts with its Unicode version, source URLs in comments, and is regenerated only by a manual, reviewed commit (`npm run generate:unicode`, a script added with the text slice). The generator writes only source files; fetched content is never executed, and no runtime code performs network access.

**Why:** hand-written ranges rot silently and cannot be audited. A generated table with an explicit version is reviewable, reproducible, and makes ambiguous-width behavior a specification rather than a guess.

## D3. Suspense and transitions in the host config — accepted

**Blocks:** `renderer/` (slice 4).

The renderer implements **synchronous-correct** semantics: a terminal frame is always committed immediately, so transition/suspension host-config methods are implemented as immediate admission of the commit, not stubbed with a bare `return true`. What this means (a transition renders and commits in the same tick; `Suspense` fallback appears only when a component actually throws a promise; there is no preloading/painting phase beyond the commit) is written in the renderer contract in `AGENTS.md` and proven by tests.

**Why:** a terminal renderer has no off-screen paint phase to defer to. The semantics are real, small, and must be documented and tested — "never silently stub" is a testable property, not a comment.

## D4. Runtime floor — accepted

**Blocks:** CI matrix.

Node >= 22. `engines.node` is `>=22`, TypeScript target is ES2023, tests run through Node's built-in type stripping and `node:test` with no build step. One runtime, one test path. A lower floor or explicit Bun/Deno support is out of scope until a consumer needs it, and would be a new decision.

## D5. CI and branch protection — accepted

A GitHub Actions workflow is added when the repository gets a remote. It runs, in order: `npm ci --ignore-scripts`, `npm run audit:deps`, `npm audit --omit=optional`, `npm run typecheck`, `npm test`, `npm run build`, `npm pack --dry-run`. `main` is protected: no force-push, required review, required status check from the workflow. Dependency updates arrive only through the reviewed allowlist, never automated bumps. Every command is already a script in `package.json`, so the workflow is a transcription, not new logic.


**Implementation (2026-12-28):** the organization is `argon-oss` (GitHub org `argon-oss`, npm scope `@argon-oss`). The repository is `argon-oss/glyph`; the CI workflow is `.github/workflows/ci.yml` (job `ci`: `npm ci --ignore-scripts`, `npm run audit:deps`, `npm audit --omit=optional`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm pack --dry-run`). `main` requires the `ci` check and one approving review, forbids force-pushes and deletions. Dependabot is disabled (`.github/dependabot.yml` with `updates: []`) because dependency updates go through the reviewed allowlist. The organization site is served from `argon-oss/argon-oss.github.io` (legacy Pages source `main` / root), with the glyph pages under `/glyph/`; this repository no longer carries `site/`, a site guard or a Pages workflow. The package scope is `@argon-oss/glyph`; `glyph/LICENSE` mirrors the root `LICENSE` (Apache-2.0), and the site pages carry their own `LICENSE` copy in `argon-oss.github.io/glyph/`.

## D6. Error and diagnostic model — accepted

**Blocks:** `session.ts`, `components/ErrorOverview`.

- Errors thrown by components propagate to the root; `session` owns the error boundary and hands a `GlyphError` (`code`, message, `cause`, and the component stack) to `ErrorOverview`.
- Stack frames for the overlay are parsed by an in-repo parser (`src/components/stack-frames.ts`): file, line, column, function — sufficient for highlighting a source excerpt; the session reads the file with `node:fs` and injects a `readSource` callback, and a throwing reader yields no excerpt. No `stack-utils`, no `code-excerpt`.
- `onFrame` receives a typed `FrameDiagnostics` value: phase timings (layout, render, diff, serialize, write), whether the frame was a full repaint, and the reason (`resize`, `offscreen`, `clear`, `first-frame`), plus the number of patches and cells changed. No product-specific debug flags or environment variables; the caller decides what to do with the value.
- Both shapes are defined next to the slice that first produces them — `FrameDiagnostics` is implemented in `frame/diagnostics.ts` (`frameDiagnostics(input)`), `GlyphError` in `components/glyph-error.ts` and the stack parser in `components/stack-frames.ts` (`parseStackFrames`) — and covered by tests. Because `node:` is confined to `session`, `ErrorOverview` takes `readSource` from the session and renders no excerpt without it.

**Why:** the overlay is the last line of defense when a component throws, and it cannot depend on a stack-formatting package. Diagnostics are data, not printed text; the consumer chooses.

**Implementation (2026-12-29):** the session wraps an uncaught error in `GlyphError` with code `GLYPH_RENDER_ERROR`, copies the original stack when there is one and passes `readSource` backed by `readFileSync` (`file://` URLs resolved, relative paths resolved, unreadable files and malformed URLs yield no excerpt). `onFrame` is called only for frames with patches; `timings.layout` is `0` because `paint` performs layout inside the reported `render` span.

## D7. Snapshot policy for golden tests — accepted

**Blocks:** the first golden fixture.

Small expectations (under ~20 lines: one parse, one wrap, one patch list) live inline in the test body as literal strings or values. Full-screen frames and byte streams live in `test/golden/` as committed, human-readable fixtures read with `node:fs`, with the input and the expected output in separate files. There is no auto-update flag: a fixture changes only when a human edits it, and the diff of that edit is the review. A test that regenerates its own expectation is not a test.

**Why:** goldens are the specification for terminal behavior. If they can be rewritten by a command, a regression becomes a one-line diff nobody reads.

## D8. Contract linting without a toolchain dependency — accepted

The mechanical rules of AGENTS.md are enforced by `scripts/lint.mjs`, a dependency-free Node script (`npm run lint`, wired into CI after `typecheck`). It checks: banned type escapes (`any`, `as unknown as`, `@ts-expect-error`) and non-null assertions in `src/`; module-level `let`; marker words and empty `catch`; `kebab-case.ts` / `PascalCase.tsx` file naming; React imports confined to `renderer/`, `components/`, `hooks/`; `node:` builtins and `process` confined to `session`; timers/microtasks confined to `renderer`, `input`, `session`; `console` confined to `renderer` and `session`; cross-layer imports only through a layer's `index.ts` and only downward in the layer order; relative imports carrying the `.ts` extension. `tsconfig.json` adds `noUnusedLocals`, `noUnusedParameters`, `allowUnreachableCode: false`, `allowUnusedLabels: false`, `forceConsistentCasingInFileNames`.

**Why:** the supply-chain invariant keeps the lockfile to the React runtime and a small dev allowlist; pulling ESLint + typescript-eslint + Prettier (94 packages for the gts stack, 235 for `gts` itself) would contradict it. The linter covers the hygiene classes that reviewers found repeatedly, while behavior (clipping, graphemes, streaming state) stays with tests and adversarial review. Formatting is intentionally not enforced yet: a Prettier pass would churn ~30–40 files and is deferred to a separate style commit.

**Plan:** a standalone, dependency-free linter for JS/TS (a lightweight alternative to gts, at most ~10 packages, ideally none) is planned as a separate Argon OSS repository — created as private placeholder `argon-oss/spinel` (README only; name from the Argon naming convention: mineral, CLI alias `spn`, scope: testing/contract verification/linters). `scripts/lint.mjs` is the seed of its rule set.

**Amendment (2027-01-01):** the rules were extracted to `argon-oss/spinel` (now public), and `spinel.config.json` at the repository root is the authoritative configuration reproducing the checks above (layers `termio`…`hooks`, `rootLayer` `session`, index-only cross-layer imports, import extensions, external imports denied except `react`/`react-reconciler`, and the same React/Node/timer/console/process confinement; `console` is confined to `renderer` and `session`, exactly as `scripts/lint.mjs` has it). spinel is not published to npm — the registry name is taken by an unrelated package — and `scripts/audit-deps.mjs` only allows registry-pinned packages, so `scripts/lint.mjs` remains the CI runner. `scripts/lint-parity.mjs` (wired into `npm run lint`) runs spinel from a sibling `../spinel` checkout when present, asserts zero problems on `src`+`test`, and asserts spinel's rule set covers every invariant class the local runner enforces; it skips cleanly when no checkout is present. Two deliberate gaps remain documented in that script: the local `test-deep-import` rule (with `DEEP_IMPORT_EXEMPT`) has no spinel equivalent because spinel exempts tests from boundary rules, and spinel's config is otherwise a strict match. When spinel is published, the local runner is deleted and CI installs spinel pinned.

## D9. Session lifecycle and terminal-state ownership — accepted

**Blocks:** `session.ts` (slice 8), `src/index.ts`.

- **Streams.** `Options` takes structural handles (`stdin`, `stdout`, `stderr`) defaulting to the process streams; the session never inspects other process state. Fixing handle shape rather than the TTY classes lets tests and embedders pass plain objects.
- **Frame loop.** A commit requests one paint; the session settles all synchronous work (pending sync flush, auto-focus, paint) in a flag-driven loop on the stack that caused it, draining until no work remains, with each iteration committing once, and never paints re-entrantly. A commit driven by React's own scheduler (an async state update) flushes its passive effects in one microtask before painting, so effects make their terminal claims before the frame. Frames come from `paint`/`planFrame`/`serializeFrame` unchanged; a plan without patches writes no bytes and reports no `onFrame`.
- **Input.** `InputParser.pending` is true while the parser holds an incomplete sequence, an open paste, or an incomplete UTF-8 tail. When a chunk leaves the parser pending, the session arms one 50 ms disambiguation timer — the conventional xterm-style delay; the next chunk or dispose cancels it, and at the timeout `parser.flush()` dispatches the resolved events through the normal input path, so a lone Escape reaches handlers as a key press. A sequence split across chunks within the window stays a sequence; after the window the documented tradeoff is Escape followed by the remaining bytes as literal text. The timer is a separate session-owned handle, never a `TimingContext` handle.
- **Raw mode** is reference-counted across active `useInput` holders: acquired on the first holder and released on the last, and released once on dispose if any holder is still active. A stdin without `isTTY` or `setRawMode` reports `isRawModeSupported: false`.
- **Terminal state** uses the same `createTerminalSlot` as the test fake, with one shared rank counter: the highest live tree-position rank wins per slot. The session encodes OSC 2 title, OSC 21337 tab status, `CSI ?1049h/l` alternate screen and the frame cursor, and restores live title/tab-status/alternate state and `CSI ?25h` on dispose. Title and tab text cannot inject escape sequences (controls stripped, tab values escaped).
- **Errors.** An uncaught component error replaces the tree with `ErrorOverview` while the session stays mounted; an error while building or rendering the overlay goes to `stderr`; `exit(error)` writes the error to `stderr` in a `try` and disposes in a `finally`, so a failing stderr write cannot keep the session alive. A failed frame write drops the diff base and is reported to `stderr`; a throwing `onFrame` is reported after the frame is written; neither escapes the settle loop.
- **Cleanup.** `dispose` is idempotent and runs on unmount, `exit` and Ctrl+C: listeners removed, timers cancelled, console restored, raw mode released, `waitUntilExit` resolved once in a `finally`. Every cleanup step is best-effort and independent: a throwing write or callback is reported to `stderr` and the later steps still attempt (terminal resets and `CSI ?25h` included). A failed startup attach rolls back its earlier steps (listeners, `pause`, and the console methods already patched) so a retry attaches everything. Events remaining in a chunk after an exit request are dropped.
- **`exitOnCtrlC`** defaults to true; `patchConsole` defaults to false and patches the five console methods `log`, `info`, `warn`, `error` and `debug` only (writes through stdout, forces a full repaint and is restored on dispose); the remaining console methods are unpatched.
- **Writes outside the frame loop.** `StdoutContext.write(data)` writes straight to stdout and invalidates the diff base, so the next frame is a full repaint; the session never diffs against terminal content it did not paint.
- **Search highlight** is the session's literal, non-overlapping match count over the painted screen text, recomputed whenever screen content changes.
- **State ownership.** No module-level mutable state; every session value lives in one `createSession` closure, and `SessionProvider` only reads stores through `useSyncExternalStore`.
