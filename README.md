# Atlas — a living visual map of your codebase

> They built a better document; Atlas is building a living map.

In the AI era we write less code and review more of it. When an agent changes 30
files, line-by-line review breaks down. **Atlas gives every codebase a persistent,
layered, visual model — and renders every change as a visual diff on that model.**
Reviewers see the *shape* of a change at the system, design, and flow levels, and
click through to code only where attention is needed.

This repository is a working **Phase-1 implementation**: a Claude Code skill +
CLI that builds the model, analyzes a change against it, and emits an interactive
HTML artifact — grounded, true by construction.

---

## The four differentiators

1. **Persistent layered model.** Changes accumulate on one canvas in `.atlas/`.
   Recaps are *views* of the model, not disposable per-change documents. The same
   service looks the same in every review, so your mental map can build over time.
2. **Pattern-aware rendering.** A change is drawn in the *vocabulary of the design*:
   a **store** shows state + actions + subscribers and highlights which changed; a
   **factory** shows its product family ("now produces a 4th product type").
3. **Zoomable layers with click-to-code.** System → Design → Flow → Code as
   navigation, not illustration. Every node drills down to real lines.
4. **Diff-first, not plan-first.** Works on any change — agent PRs, human PRs,
   plan-less edits, "what happened this week."

Plus the thing reviewers fear most from AI: the **unrequested side effect**. Atlas
splits every change into **what you asked for** vs. **what else got touched** vs.
the **blast radius**, and puts the side effects first.

---

## Quick start

```bash
npm install
npm run build          # compile to dist/  (or use `npm run dev -- <args>` via tsx)

# 1. Cold start: build the persistent model (TS/JS + Python)
node dist/cli.js scan .

# 2. Recap a change as a layered visual diff
node dist/cli.js recap . --intent "add archive support to the todo store" --open

# 3. Browse the whole-codebase map
node dist/cli.js view . --open
```

The model lives in `.atlas/model.json` — versioned with your code, diffable, no
server. Artifacts are written to `.atlas/artifacts/`.

---

## Install on a new PC (Claude Code plugin)

Atlas is two coupled pieces: the **`atlas` CLI engine** (does the grounded work)
and a thin **Claude Code skill** (drives it). To use `/atlas` in *any* repo on a
fresh machine:

**1. Install the engine** — puts `atlas` on your PATH; it builds on install:

```bash
npm install -g github:razielron/atlas-vizualizaion
atlas --help        # verify it resolved
```

**2. Install the skill** as a plugin, from inside Claude Code:

```
/plugin marketplace add razielron/atlas-vizualizaion
/plugin install atlas@atlas
```

`/atlas` is now available in every project. Update later with
`/plugin marketplace update atlas`.

> Needs Node ≥ 18 and git. If `atlas` isn't found after step 1, reopen your
> terminal so the new PATH entry is picked up. Private-repo installs need
> `gh auth login` (or a `GITHUB_TOKEN`).

Prefer to work inside this repo only? Skip the plugin — clone it, run
`npm install && npm run build`, and open it in Claude Code; the project-scoped
skill in `.claude/skills/atlas/` loads automatically.

---

## See it work (the included demo)

`examples/todo-app/` is a small TS app exercising all the built-in designs — a
zustand **store**, a **factory**, an **entity**, an express **API**, and **events**.
Reproduce the flagship review scenario:

```bash
# make the example its own repo with a baseline commit
cp -r examples/todo-app /tmp/todo-app && cd /tmp/todo-app
git init -q && git add -A && git commit -qm baseline

# build the model, then make an "agent" change:
node /path/to/atlas/dist/cli.js scan .
#   - requested: add `archiveTodo`/`archived` to the store, add DELETE /todos/:id
#   - side effects: add a Hexagon to the factory, a `role` field to User, touch notify.ts
# ...apply those edits, then:

node /path/to/atlas/dist/cli.js recap . \
  --intent "add archive support to the todo store and a DELETE /todos/:id route" \
  --paths "src/store/**,src/api/**" --open
```

Atlas classifies the change as **design-level**, and the artifact shows:

- an **intent split** — 4 requested changes, and 7 side-effect nodes across the
  factory, the `User` model, and the notify service, flagged *eyes here*;
- a **change narrative** — "Factory `createShape` now produces a 4th product type:
  `Hexagon`", "Store `useTodoStore` (zustand): +1 action (archiveTodo); +1 state
  field (archived)", "Entity `User` gained `role`";
- the **Design layer**, rendering the store as a store and the factory as a
  product family with the added parts in green;
- the **System layer**, a stable graph with a dashed **blast-radius halo** on the
  modules that import the changed code.

---

## CLI reference

```
atlas scan [path]                 Build/refresh the persistent model in .atlas/
  --include-tests                 Include *.test / *.spec files
  --max-files <n>                 Cap files scanned (large-repo guard)

atlas recap [path]                Render a change as a layered visual diff
  --base <ref>                    Base revision (default: HEAD)
  --head <ref|WORKTREE>           Head revision (default: WORKTREE = uncommitted)
  --intent "<text>"               What was requested — enables the intent split
  --paths <glob,glob>             Scope globs for the request
  --editor <vscode|none|prefix>   Click-to-code scheme (default: vscode)
  --force                         Emit an artifact even for small changes
  --json                          Also print the recap as JSON (for the skill)
  --open                          Open the artifact in the browser
  --out <file>                    Output path

atlas view [path]                 Render the whole model as an artifact
  --scan                          Rescan before rendering
```

---

## How it maps to the product spec

| Spec | Where it lives |
|---|---|
| Persistent layered model (`.atlas/`) | `src/model/` (types, store, versioned snapshots) |
| True-by-construction extraction | `src/scan/` (TS via compiler API, Python heuristics) |
| Visualization Registry (detect + render + diff semantics) | `src/registry/` |
| Store & Factory (pattern-aware) | `src/registry/designs/store.ts`, `factory.ts` |
| Diff → symbols → intent split → blast radius → altitude | `src/pipeline/recap.ts` |
| "Before" model reconstruction from git blobs | `src/pipeline/before.ts` |
| Proportionality gate ("know when to stay silent") | `recap.ts` (`proportionality`) |
| Model-drift reconciliation | `recap.ts` (`detectDrift`) |
| Interactive layered artifact (zoom + click-to-code) | `src/render/` |
| Secret redaction | `src/render/redact.ts` |
| Skill-first product form | `.claude/skills/atlas/SKILL.md` |

---

## Architecture

```
src/
  model/       AtlasModel/Node/Edge/DesignInstance + persistent store (.atlas/)
  scan/        language extraction → grounded "facts" → base graph
    ts.ts        TypeScript/JS via the TypeScript compiler API
    py.ts        Python via structural heuristics
    build.ts     facts → services/modules/symbols/edges (imports, calls, routes, events)
  registry/    the Visualization Registry
    designs/     store, factory, data-model, api-surface (detect + parts + render)
  diff/        git access, unified-diff parsing, intent matching
  pipeline/    scan (cold start) · before (reconstruct base) · recap (the analysis)
  render/      self-contained HTML artifact: layers, edge overlay, redaction
  cli.ts       atlas scan | recap | view
```

### Grounding guarantees (non-negotiable)

- **True by construction** — nodes, edges, change flags and file maps derive
  mechanically from the real diff and AST. The model writes prose freely only in
  the narrative.
- **Inferred ≠ extracted** — inferred elements (e.g. name-based call edges) are
  marked `inferred` and shown with a ◇ marker.
- **Proportionality** — small changes get a small visual or none.
- **Secret redaction** — the artifact never transcribes diff content; free text is
  additionally run through a redactor.

---

## The registry

Each design type bundles three things (`src/registry/types.ts`):

1. **detect** — grounded heuristics that recognize the design in the model.
2. **parts** — what constitutes it, so diffing knows what "changed" means.
3. **render** — its native visual vocabulary.

Built-ins: `service/module architecture`, `data model`, `api surface`, `data
flow`, and the pattern-aware `store` and `factory`. The contract is deliberately
thin and data-driven so the catalog can later be fetched at runtime (the
live-registry pattern) and grown by teams.

---

## Development

```bash
npm run typecheck     # tsc --noEmit
npm test              # vitest (unit + end-to-end recap against real temp git repos)
npm run build         # emit dist/
```

Requirements: Node ≥ 18, git (for `recap`), Python only if you scan `.py` files.

---

## Status

**In (Phase 1):** cold-start model, TS/JS + Python, layers 1/3/4 + layer 2 with
store & factory, annotated single-graph rendering, change narrative, intent split,
interactive HTML with zoom + click-to-code, persistent model in `.atlas/`, the
`/atlas` skill.

**Out (next):** hosted sharing, GitHub Action, time-lapse comprehension mode,
community registry, the visualization-first IDE. See the product definition for the
full roadmap.

## License

MIT.
