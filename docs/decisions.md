# Open decisions

Decisions that the architecture depends on but that are not yet made. Each one names the slice it blocks, the options, and the default if nobody objects. When a decision is made, it moves into `AGENTS.md` (or the relevant interface contract) and the row is removed from here.

---

## D1. `react-reconciler` is not `react`

**Blocks:** `renderer/` (slice 4), `session.ts`.

`react-reconciler` is a separate npm package. Principle 1 allows `react` as the only runtime dependency. Options:

- **A — treat the React runtime as the unit.** Peer dependencies: `react` and `react-reconciler`. The allowlist gains one entry. Renders through React's own reconciler, as `ink` does.
- **B — own host loop.** No reconciler package: `renderer/` implements its own tree diffing around React elements, or replaces React for the host tree. More code, narrower React feature support (hooks still work if React's runtime is used for components), no dependency on a package whose internals are not a stable API.

**Default:** A. The user's "only react" constraint is about the React ecosystem, and writing a second React reconciler is not where the value is. If the constraint is literal, B must be chosen before slice 4 starts.

---

## D2. Unicode data provenance for `text/`

**Blocks:** `text/` (slice 2), golden expectations for ambiguous-width characters.

- **A — checked-in generated table.** `scripts/generate-unicode.mjs` downloads the EastAsianWidth/emoji data files from unicode.org at generation time and writes a versioned table into `src/text/`. The generated file records the Unicode version and source URL. Regeneration is a manual, reviewed commit.
- **B — hand-written ranges.** No generator; ranges written by hand and reviewed. Smaller, but becomes stale silently.

**Default:** A. One recorded Unicode version (the latest stable at the time of the first table) and a generator, so the table is auditable and the version is explicit. Note: the generator fetches remote data, so it is the one place the supply-chain rule "no remote fetches" must be explicitly waived — it writes only a reviewed source file, never executes fetched content.

---

## D3. Suspense and transitions in the host config

**Blocks:** `renderer/` (slice 4).

React 19's host config requires transition/suspension methods (`maySuspendCommit`, `preloadInstance`, `startSuspendingCommit`, `suspendInstance`, `waitForCommitToBeReady`, ...). The reference stubs them. Options:

- **A — declare `Suspense`/transitions unsupported** with a typed error when a transition or suspended commit is requested. Honest, small, and every stub becomes a refusal with a test.
- **B — implement synchronous-correct semantics.** Suspensions behave as never-suspending; transitions are synchronous. Valid, because the terminal frame is always committed at once — but it must be documented as a semantic, not hidden behind `return true`.

**Default:** B, documented in the renderer contract, because it is the actual semantics of a terminal renderer and matches React's synchronous mode. "Never silently stub" is satisfied by writing down what the behavior is and testing it.

---

## D4. Runtime floor

**Blocks:** nothing directly; affects `engines`, syntax used in `src/`, and CI matrix.

Current: `engines.node >= 22`, TypeScript target ES2023, tests on Node's built-in type stripping. Node 22 is the first LTS with stable type stripping and `node:test`. The reference supported older Node. Options:

- **A — keep >= 22.** Use `import type`, no enums (already enforced by `erasableSyntaxOnly`), `node:test`. One runtime to test, no build step for tests.
- **B — lower floor (>= 20) or support Bun/Deno explicitly.** Requires a test runner and a build step in `test`, and a CI matrix.

**Default:** A. `glyph` is a new package; Node 22+ is a reasonable floor for a terminal UI engine.

---

## D5. CI and branch protection

**Blocks:** nothing; should exist before the second contributor or the first external PR.

Minimum: GitHub Actions running `npm ci --ignore-scripts`, `npm run audit:deps`, `npm audit --omit=optional`, `npm run typecheck`, `npm test`, `npm run build`, plus `npm pack --dry-run` to verify the published file set. Branch protection: no force-push to `main`, required review, required status checks. Dependabot/Renovate with signed commits and the allowlist audit as the gate.

**Default:** the workflow file is added when the remote exists; everything it runs is already a script in `package.json`.

---

## D6. Error and diagnostic model

**Blocks:** `session.ts`, `components/ErrorOverview`.

The reference surfaces component errors through an overlay that reads stack frames from disk with `stack-utils`/`code-excerpt` (both removed). `glyph` needs its own answer:

- Where errors are thrown, how they reach the overlay, and what the overlay renders without third-party stack utilities.
- A structured diagnostic for `onFrame` / debug mode: what a flicker or a full repaint records, without product-specific `CLAUDE_CODE_*` flags.

**Default:** a tiny in-repo stack frame parser (file, line, column, function) sufficient for the overlay, and a typed `FrameDiagnostics` value — both driven by tests, neither importing outside packages.

---

## D7. Snapshot policy for golden tests

**Blocks:** nothing; should be decided before the first golden fixture is committed.

Golden tests are the specification. Options:

- **A — committed human-readable fixtures.** `.snap`-style files in `test/golden/`, read with `node:fs` in the test. Reviewable in a diff, never rewritten automatically.
- **B — inline expected values** in the test body. Small cases live inline; large streams live in fixture files.

**Default:** B for anything under ~20 lines, A for full-screen and byte-stream fixtures. No auto-update flag: a fixture changes only when a human edits it.
