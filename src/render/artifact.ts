/**
 * Assemble the full self-contained interactive artifact from a Recap (or a whole
 * model). One HTML file, no external requests: layered zoom, annotated single
 * graph, intent split, change narrative, and click-to-code.
 */
import type { ChangeFlag, NodeChange, Recap } from "../model/change.js";
import type { AtlasModel } from "../model/types.js";
import { esc } from "../util/html.js";
import { ARTIFACT_CSS } from "./css.js";
import {
  type LayerCtx,
  type NodeMeta,
  renderCode,
  renderDesign,
  renderFlow,
  renderSystem,
} from "./layers.js";
import { makeLinker, type LinkOptions } from "./link.js";
import { redact } from "./redact.js";
import { ARTIFACT_JS } from "./script.js";

export interface ArtifactOptions extends LinkOptions {
  title?: string;
  /** Emit even when the recap is not proportional. */
  force?: boolean;
}

const ALT_LABEL: Record<string, string> = {
  none: "no impact",
  code: "code",
  flow: "flow",
  design: "design",
  system: "system",
};

export function renderRecapArtifact(recap: Recap, model: AtlasModel, opts: ArtifactOptions = {}): string {
  const linker = makeLinker(model, opts);
  const flags = new Map<string, ChangeFlag>(recap.nodeChanges.map((n) => [n.nodeId, n.flag]));
  const focus = buildFocus(recap, model);

  const ctx: LayerCtx = { model, flags, linker, focus, edges: [], nodeMeta: {} };

  // Render layers first so nodeMeta + edges get populated.
  const systemHtml = renderSystem(ctx);
  const designHtml = renderDesign(ctx, recap.designChanges);
  const flowHtml = renderFlow(ctx, recap.designChanges);
  const codeHtml = renderCode(ctx, recap.changeset);

  const counts = countFlags(recap.nodeChanges);
  const spec = `${esc(recap.changeset.base)} → ${esc(recap.changeset.head)}`;
  const header = `
    <header class="app">
      <h1>Atlas</h1>
      <span class="badge alt-${recap.altitude}">${ALT_LABEL[recap.altitude]} change</span>
      <span class="sub">${esc(model.repo.name)} · <span class="mono">${spec}</span></span>
    </header>
    <div class="grounding">
      True by construction — nodes, edges and flags derive from the real diff.
      <span class="dot" style="background:var(--added)"></span>${counts.added} added
      <span class="dot" style="background:var(--removed)"></span>${counts.removed} removed
      <span class="dot" style="background:var(--modified)"></span>${counts.modified} modified
      <span class="dot" style="background:var(--blast)"></span>${counts.blast} blast
    </div>`;

  const propNote = recap.proportional
    ? ""
    : `<div class="card prop-skip"><h2>Atlas stayed quiet</h2><div>${esc(recap.proportionalReason)} A diagram would be noise for a change this small — the code layer below still has the details.</div></div>`;

  const body = recap.proportional
    ? intentSplit(recap, model, linker) + narrativeCard(recap) + layerTabs(systemHtml, designHtml, flowHtml, codeHtml)
    : propNote + layerTabs("", "", "", codeHtml, "code");

  const drift = recap.driftedFiles.length
    ? `<div class="card"><h2>Model drift</h2><div class="hint" style="margin:0">${recap.driftedFiles.length} file(s) changed outside this diff since the model was last built — reconcile with <span class="mono">atlas scan</span>: ${recap.driftedFiles.slice(0, 8).map(esc).join(", ")}${recap.driftedFiles.length > 8 ? " …" : ""}</div></div>`
    : "";

  return shell(opts.title ?? `Atlas — ${model.repo.name}`, header + body + drift, ctx.nodeMeta, ctx.edges);
}

export function renderModelArtifact(model: AtlasModel, opts: ArtifactOptions = {}): string {
  const linker = makeLinker(model, opts);
  const ctx: LayerCtx = { model, flags: new Map(), linker, focus: null, edges: [], nodeMeta: {} };
  const systemHtml = renderSystem(ctx);
  const designHtml = renderDesign(ctx, null);
  const flowHtml = renderFlow(ctx, null);
  const codeHtml = renderCode(ctx, null);

  const header = `
    <header class="app">
      <h1>Atlas</h1>
      <span class="badge alt-code">model</span>
      <span class="sub">${esc(model.repo.name)} · ${model.stats.files} files · ${model.stats.nodes} nodes · ${model.stats.designs} designs</span>
    </header>
    <div class="grounding">A persistent, layered map of the codebase. Same layout every time, so your mental model can build on it.</div>`;

  return shell(
    opts.title ?? `Atlas — ${model.repo.name}`,
    header + layerTabs(systemHtml, designHtml, flowHtml, codeHtml),
    ctx.nodeMeta,
    ctx.edges,
  );
}

// ---- sections --------------------------------------------------------------

function intentSplit(recap: Recap, model: AtlasModel, linker: ReturnType<typeof makeLinker>): string {
  const byId = new Map(recap.nodeChanges.map((n) => [n.nodeId, n]));
  const col = (title: string, cls: string, ids: string[]): string => {
    const items = ids
      .map((id) => byId.get(id))
      .filter((x): x is NodeChange => !!x)
      .filter((nc) => model.nodes[nc.nodeId]);
    const lines = items.slice(0, 18).map((nc) => nodeLine(model, nc, linker)).join("");
    const more = items.length > 18 ? `<div class="node-line"><span class="reason">+${items.length - 18} more</span></div>` : "";
    return `<div class="col ${cls}"><h3>${esc(title)} <span class="count">${items.length}</span></h3>${lines || '<div class="empty">none</div>'}${more}</div>`;
  };

  if (recap.intent.provided) {
    return `<div class="card"><h2>Intent split — what you asked for vs. what else got touched</h2>
      <div class="intent">
        ${col("Requested", "req", recap.intent.requested)}
        ${col("Side effects", "side", recap.intent.sideEffects)}
        ${col("Blast radius", "blast", recap.intent.blast)}
      </div>
      ${recap.intent.description ? `<div class="hint" style="margin-top:10px">Requested: “${esc(recap.intent.description)}”</div>` : ""}
    </div>`;
  }
  return `<div class="card"><h2>What changed</h2>
    <div class="intent">
      ${col("Direct changes", "req", recap.intent.requested)}
      ${col("Blast radius", "blast", recap.intent.blast)}
    </div>
    <div class="hint" style="margin-top:10px">Tip: pass <span class="mono">--intent "…"</span> to split requested changes from side effects.</div>
  </div>`;
}

function nodeLine(model: AtlasModel, nc: NodeChange, linker: ReturnType<typeof makeLinker>): string {
  const node = model.nodes[nc.nodeId];
  if (!node) return "";
  const href = linker.href(nc.nodeId);
  return `<div class="node-line" data-node-id="${esc(nc.nodeId)}">
    <span class="k">${esc(node.kind)}</span>
    <a class="flag-${nc.flag}" style="background:transparent" href="${esc(href)}">${esc(shortName(node.name))}</a>
    <span class="reason">${esc(redact(nc.reason))}</span>
  </div>`;
}

function narrativeCard(recap: Recap): string {
  if (!recap.narrative.length) return "";
  const steps = recap.narrative
    .map(
      (s) =>
        `<div class="step"><div class="num"></div><div class="txt">${mdInline(s.text)}${s.inferred ? '<span class="inferred">inferred</span>' : ""}</div></div>`,
    )
    .join("");
  return `<div class="card"><h2>Change narrative</h2><div class="story">${steps}</div></div>`;
}

function layerTabs(system: string, design: string, flow: string, code: string, active = "system"): string {
  const tab = (id: string, n: string, label: string) =>
    `<button data-layer="${id}" class="${id === active ? "active" : ""}"><span class="n">${n}</span> ${label}</button>`;
  const layer = (id: string, html: string) =>
    `<div class="layer ${id === active ? "active" : ""}" id="layer-${id}">${html}</div>`;
  return `
    <div class="tabs">
      ${tab("system", "1", "System")}
      ${tab("design", "2", "Design")}
      ${tab("flow", "3", "Flow")}
      ${tab("code", "4", "Code")}
    </div>
    ${layer("system", system)}
    ${layer("design", design)}
    ${layer("flow", flow)}
    ${layer("code", code)}
    <div class="legend">
      <span><span class="sw" style="background:var(--added)"></span>added</span>
      <span><span class="sw" style="background:var(--removed)"></span>removed</span>
      <span><span class="sw" style="background:var(--modified)"></span>modified</span>
      <span><span class="sw" style="background:var(--blast)"></span>blast radius</span>
      <span>◇ = inferred, not extracted</span>
    </div>`;
}

// ---- shell -----------------------------------------------------------------

function shell(title: string, body: string, nodeMeta: Record<string, NodeMeta>, edges: unknown[]): string {
  const data = JSON.stringify({ nodes: nodeMeta, edges }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${ARTIFACT_CSS}</style>
</head>
<body>
<div class="wrap">
${body}
<footer class="app">
  Generated by Atlas · structured elements are true by construction from the real diff; narrative prose may generalize · secrets are redacted, never transcribed · inferred elements are marked ◇.
</footer>
</div>
<div id="pop"></div>
<script>window.__ATLAS__ = ${data};</script>
<script>${ARTIFACT_JS}</script>
</body>
</html>`;
}

// ---- helpers ---------------------------------------------------------------

function buildFocus(recap: Recap, model: AtlasModel): Set<string> {
  const focus = new Set<string>();
  for (const nc of recap.nodeChanges) {
    focus.add(nc.nodeId);
    let node = model.nodes[nc.nodeId];
    // Walk up to include the containing module and service.
    let guard = 0;
    while (node?.parent && guard++ < 6) {
      focus.add(node.parent);
      node = model.nodes[node.parent];
    }
  }
  return focus;
}

function countFlags(changes: NodeChange[]): Record<ChangeFlag, number> {
  const c: Record<ChangeFlag, number> = { added: 0, removed: 0, modified: 0, blast: 0 };
  for (const ch of changes) c[ch.flag]++;
  return c;
}

function shortName(name: string): string {
  return (name.split("/").pop() ?? name).replace(/^.*#/, "");
}

/** Escape HTML then render `inline code` spans. */
function mdInline(text: string): string {
  const escaped = esc(redact(text));
  return escaped.replace(/`([^`]+)`/g, "<code>$1</code>");
}
