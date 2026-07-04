---
name: atlas
description: >-
  Render a change as a layered visual map instead of reviewing a raw diff. Use
  when the user wants to understand, review, or "recap" what an agent (or a
  branch/PR/commit) changed — especially large multi-file AI changes — or asks
  "what actually happened here", "show me the blast radius", "visualize this
  change", or "map this codebase". Builds and maintains a persistent model in
  .atlas/ and emits an interactive HTML artifact with a system → design → flow →
  code zoom and an intent split (requested vs. side effects).
---

# Atlas — a living visual map of the codebase

Atlas turns a change into a **layered visual diff on a persistent model**, so the
reviewer sees the *shape* of a change (system → design → flow → code) and the
**intent split** — what was asked for vs. what else got touched — before reading
a single line of raw diff.

The engine is a real CLI — a self-contained binary bundled *with this plugin*
(and also installable standalone). Your job is to drive it, read its grounded
output, and add judgment on top — never to invent structure the tool didn't
extract.

## The `atlas` engine

Every step below runs the `atlas` command. When this plugin is enabled, `atlas`
is already on your PATH — it launches the engine bundled inside the plugin
(`bundle/atlas.cjs` via `bin/atlas`), so **nothing needs to be installed**; Node
(which Claude Code already runs on) is the only requirement.

If a call ever fails with `atlas: command not found`, the bundled launcher isn't
resolving. Tell the user they can install the engine standalone with
`npm install -g github:razielron/atlas-vizualizaion`, then retry. Never fall back
to hand-authoring the model — the grounding guarantee depends on the engine.

## When to use

- The user is reviewing agent output ("the agent changed 14 files — what happened?").
- The user asks to recap a branch, PR, commit range, or working-tree changes.
- The user is onboarding to / returning to a codebase and wants the map.

## Cold start (first run in a repo)

If `.atlas/model.json` does not exist, build the model first:

```
atlas scan .
```

This is grounded: it parses TS/JS (via the TypeScript compiler API) and Python and
writes a persistent, versioned model to `.atlas/`. It is committed with the code
and is itself diffable — no server required.

## Recap a change (the wedge)

Collect the user's *intent* — usually the task they gave the agent — and pass it
so Atlas can separate requested changes from side effects. Prefer `--json` so you
get the structured recap to reason over, plus the HTML artifact for the human.

```
atlas recap . --intent "<what the user asked the agent to do>" \
              --paths "<globs the request is scoped to, comma-separated>" \
              --json
```

Common variants:
- Uncommitted agent changes (default): `atlas recap .`
- A branch vs main: `atlas recap . --base main --head HEAD`
- A specific commit: `atlas recap . --base <sha>^ --head <sha>`

### Reading the output

The JSON recap contains:
- `altitude`: `system | design | flow | code | none` — how high the change rises.
- `proportional` + `proportionalReason`: when `false`, Atlas deliberately stayed
  quiet (e.g. a one-line fix). **Respect this** — don't force a diagram for a typo.
  Only pass `--force` if the user explicitly wants the artifact anyway.
- `intent.requested / sideEffects / blast`: the split. **Lead your summary with the
  side effects** — unrequested changes are the reviewer's sharpest fear.
- `designChanges`: pattern-aware changes ("store gained action `archiveTodo`",
  "factory now produces a 4th product type").
- `narrative`: an ordered, grounded story of the change.
- `driftedFiles`: files that changed outside this diff since the model was last
  built — suggest `atlas scan` to reconcile.

Then tell the user: what the change is at a glance, the side effects to check
first, and the path to the artifact (open it for the zoomable map + click-to-code).

## Non-negotiables (grounding — spec §7)

- **True by construction.** The CLI derives every node, edge, and change flag from
  the real diff and AST. Do not add structural claims it didn't produce. Your prose
  may generalize, but mark anything you *infer* as inferred.
- **Proportionality.** Small change → small (or no) visual. Trust `proportional`.
- **Secrets.** The artifact never transcribes diff content; don't paste secrets
  into chat either.
- **Visibility.** Artifacts inherit repo privacy; never auto-publish one.

## After the recap

- The model in `.atlas/model.json` is updated automatically on each recap. If the
  user made commits outside Atlas, run `atlas scan` to reconcile drift.
- If the user wants the whole-codebase map (not a change), use `atlas view .`.

## The registry (what Atlas can "see")

`atlas` ships opinionated built-in designs: service/module architecture, data
model/schema, API surface, data flow, and the two pattern-aware ones — **store**
and **factory**. If the user asks for a pattern Atlas doesn't detect yet, say so
plainly rather than pretending; the registry is designed to grow.
