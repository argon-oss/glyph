# Agent briefs

Rules for writing a task prompt for a subagent working in this repository. They exist because a brief that leaves the *how* open produces research loops, chat narration and unrequested rewrites instead of code.

## The failure modes this prevents

| Observed failure | Cause in the brief | Rule |
|---|---|---|
| 40 minutes of probing `Bun.stringWidth`, libc `wcwidth`, GitHub API, other projects' `node_modules`; zero edits | "Explore the reference behavior and decide" with no stopping condition | Decisions are made in the brief; the agent implements them. Any unresolved question is named and answered in the brief, never delegated. |
| Long reasoning and status prose in the chat ("now writing…", "let me check…") | No communication budget | The agent writes code, not narration. Chat output is limited to one line per commit and the final report. |
| Endless self-review and gold-plating after the layer already passed | "Review the engine for quality issues and probe edge cases" with no end | Done = the listed tests pass + a fixed checklist. Anything else is reported as an open point, not fixed. |
| Agent amended an already-stacked commit, then sliced `style.ts` and broke it mid-edit | No rule about history hygiene during a slice | Never amend a commit that has descendants. If a fix is needed, it is a new commit, or a rebase is done before reporting. |
| Big-bang file write, then fixing the pieces | No commit plan | The brief lists the commit sequence: types → implementation → tests → wiring. First commit happens in the first few tool calls. |
| Touching shared files | No ownership boundary | Exact paths the agent may write; everything else is listed as forbidden. |

## Template

Copy this and fill every section. An empty section is a missing decision, not a choice for the agent.

```markdown
You are implementing <layer/slice> of glyph in /Users/wink/Projects/ink/glyph.
Read /Users/wink/Projects/ink/glyph/AGENTS.md first; it is the binding contract.

## Ownership
You may write only: <paths>.
Do not modify: <paths>. Other agents work in this repo concurrently.
Stage only your own paths; never `git add -A` or `git add .`.

## Starting point
HEAD is <hash> <subject>. typecheck and tests are green.
Existing layers you build on: <layer>: <public exports it needs> (import from <layer>/index.ts only).

## Deliverable
Public surface in <layer>/index.ts:
- `<signature>` — <one line of semantics>
- ...

## Decisions already made (implement, do not re-litigate)
1. <decision, with the concrete behavior and the reason in one sentence>
2. ...

## Prohibitions
- No webfetch, no web search, no reading node_modules outside glyph, no reading ink-proprietarnii/node_modules.
- ink-proprietarnii/ is read-only reference. Read at most the named files; never copy or import.
- No prose in chat beyond one status line per commit. No "let me think", no narration.
- Only <deps> may be used. No new packages.
- Banned by AGENTS.md: any, as unknown as, @ts-expect-error, non-null assertions to silence tsc, dead code, special cases.

## Budget and stopping rule
- First commit within the first 5 tool calls (types + empty/minimal index).
- Finish within ~15 minutes or ~40 tool calls. If blocked, stop and report: what failed, evidence, 2 options.
- Done means: npm run typecheck exit 0, npm run lint exit 0, node --test "test/**/*.test.ts" all pass, the checklist below is satisfied.
- After it is green, do exactly these checks and nothing more:
  1. <check, e.g. grep for exports with no callers outside src/layer>
  2. <check, e.g. npm run build>
- Report anything suspicious as an open point instead of fixing it.

## Commit plan (one reason per commit, green at every step)
1. <layer>: <types>
2. <layer>: <first behavior> + tests
3. <layer>: <next behavior> + tests
...

## Tests that must exist
- <case> — <invariant proven>
- ...

## Report format (final message, <= 25 lines)
- Files created
- Commands run + last lines of real output
- git log --oneline of your commits
- Public surface exported from <layer>/index.ts
- Assumptions / open points / gaps NOT fixed
```

## Notes per slice

- **One layer per agent.** Do not hand a single prompt both `dom/` and `renderer/` if either has real invariants of its own; split by layer and start the second after the first commits.
- **Name the reference files** the agent may read (e.g. `ink-proprietarnii/src/reconciler.ts`). An open "look at the reference" invites a tour.
- **Spell out semantics that are easy to get wrong** (units, rounding, failure as a returned value vs thrown error, streaming state across chunks). If two reasonable readings exist, the brief picks one.
- **For generated data**: name the exact source URLs and version, state that the generator and the generated file are separate commits, and that the table is never hand-edited.
- **For renderer work**: state the React runtime decision (D1), the synchronous Suspense semantics (D3), and that `react-reconciler` is imported only in `renderer/`.
- **Reusing a stopped agent**: send a follow-up with the narrowed remaining scope, an explicit call/tool budget, and the stopped state (HEAD, dirty files). Do not restart the whole task in a fresh session with the same vague brief.
- **Model selection** (Artificial Analysis index: muse-ember-1.1 = 37, deepseek-v4.1-flash = 40 — same class, not a feel): `muse-ember-1.1` is the fast, high-throughput model (the GPT-6.1-Sol-like pace: quick fixes, reviews, mechanical follow-ups, small layers, any change that fits in a tight brief). `deepseek-v4.1-flash` is the deeper architectural thinker (the Claude-Opus-like pace: new invariants, reconciler semantics in `renderer`, session lifecycle, design-level review). Cheap mechanical layers (`dom`, `screen`, `input`) may run on `routerai/tencent/hy4.1-flash@provider=tencent`. On 2026-12-28 the user moved muse-ember-1.1 to Google Vertex (`routerai/meta/muse-ember-1.1@provider=google-vertex`, 300+ tok/s); use that id for new muse calls and keep the RouterAI ids for `deepseek-v4.1-flash` (`@provider=hyperbolic`) and `hy4.1-flash` (`@provider=tencent`). The model is set per `subagent` call, not in the brief.

## The lead is the router, not the implementer

The main agent is the brain, team lead and orchestrator: it makes design decisions, writes briefs with the decisions already made, routes each unit of work to the right subagent and model, and owns integration. It does not hand-verify code line by line as its main job: verification is delegated to an independent reviewer subagent (fresh session, read-only scope except its own `test/review/` findings or a written report) that runs the commands from the checklist, probes edge cases, and reports defects with reproductions. The lead reads the report, decides what is a real defect, and sends fixes to the implementer (or a quick-fix agent on `muse-ember-1.1`).

- **Implementer** (one per layer): writes `src/<layer>/**` and `test/<layer>/**` within the brief, commits atomically.
- **Reviewer** (separate session, different from the implementer): tries to falsify the layer against `AGENTS.md` and the brief's invariants; reproduces each finding with a failing command or minimal snippet; writes nothing outside its report. Reviewers run on `muse-ember-1.1` (fast and smart enough); a design-level review of architecture-heavy layers (`renderer`, `session`, `screen`) may run on `deepseek-v4.1-flash`.
- **Fixer**: mechanical repairs found by review run on `muse-ember-1.1`, scoped to the failing files and a fixed call budget.
- The lead verifies only the gate: `git status`, the layer's commits, `npm run typecheck`, `npm test` totals. Any deeper check belongs to the reviewer.
- Parallelism: independent layers (`screen+frame`, `input` parsers) may run concurrently only when their `index.ts` contracts are frozen by the lead and their ownership paths do not overlap (`dom` then `renderer` are strictly sequential).
