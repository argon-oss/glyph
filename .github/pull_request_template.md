## What changed

<!-- One or two sentences. If this is a layer slice, name the layer. -->

## Invariants

<!-- What must always hold after this change, and which test proves it. -->

## Checklist

- [ ] `npm run typecheck` passes
- [ ] `npm test` passes
- [ ] `npm run build` passes
- [ ] No new runtime dependencies; `npm run audit:deps` passes
- [ ] Layer boundaries respected (imports only from a layer's `index.ts`)
