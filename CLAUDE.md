# Atlas — notes for Claude Code

Atlas maintains a persistent, layered visual model of a codebase and renders every
change as a visual diff on it. This repo is the Phase-1 CLI + skill.

## Layout
- `src/model/` — the model contract + `.atlas/` persistence.
- `src/scan/` — grounded extraction: `ts.ts` (TypeScript compiler API), `py.ts`
  (Python heuristics), `build.ts` (facts → graph).
- `src/registry/` — the Visualization Registry; add designs under `designs/`.
- `src/diff/` — git access + unified-diff parsing + intent matching.
- `src/pipeline/` — `scan` (cold start), `before` (reconstruct base), `recap` (the analysis).
- `src/render/` — the self-contained HTML artifact.
- `src/cli.ts` — `atlas scan | recap | view`.

## Conventions
- ESM + NodeNext: intra-repo imports use explicit `.js` specifiers.
- **Grounding is the bar:** structured elements must derive mechanically from the
  real diff/AST. Mark inferred elements `inferred`. Never transcribe secrets.
- New design types implement `DesignType` (detect + parts + render) and register in
  `src/registry/index.ts`.

## Commands
- `npm run typecheck` · `npm test` (vitest, incl. end-to-end recap on temp git repos) · `npm run build`
- Try it: `node dist/cli.js scan .` then `node dist/cli.js view . --open`.

## Adding a design type
1. Create `src/registry/designs/<name>.ts` exporting a `DesignType`.
2. Detection reads `model.nodes[*].signals` / `.meta` produced by the scanner —
   add new signals in `src/scan/ts.ts` / `py.ts` if needed.
3. Register it in `REGISTRY` and `CATALOG` in `src/registry/index.ts`.
4. Add a native `render()` and CSS in `src/render/css.ts`.
