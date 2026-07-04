/**
 * Per-layer HTML rendering: System (1), Design (2), Flow (3), Code (4).
 *
 * The layers share one annotated model. Change flags color nodes green/red/
 * yellow; blast gets a dashed halo. Everything carries a data-node-id so the
 * client script can draw edges, show evidence, and link to code.
 */
import type { ChangeFlag, ChangeSet, DesignChange } from "../model/change.js";
import type { AtlasModel, AtlasNode } from "../model/types.js";
import { REGISTRY_BY_ID } from "../registry/index.js";
import type { RenderContext } from "../registry/types.js";
import { esc, flagClass } from "../util/html.js";
import type { Linker } from "./link.js";
import { redact } from "./redact.js";

export interface LayerCtx {
  model: AtlasModel;
  flags: Map<string, ChangeFlag>;
  linker: Linker;
  /** When set, only render nodes in/adjacent to this focus set (recap mode). */
  focus: Set<string> | null;
  /** Output: edges for the client overlay to draw. */
  edges: { from: string; to: string; hot: boolean }[];
  /** Output: per-node metadata for popovers. */
  nodeMeta: Record<string, NodeMeta>;
}

export interface NodeMeta {
  name: string;
  kind: string;
  evidence: string[];
  inferred: boolean;
  href: string;
  flag?: ChangeFlag;
}

const INFRA_ICON: Record<string, string> = { external: "◆", queue: "≋", database: "▤" };

function registerMeta(ctx: LayerCtx, node: AtlasNode, evidence: string[] = []): void {
  ctx.nodeMeta[node.id] = {
    name: node.name,
    kind: node.kind,
    evidence: evidence.map(redact),
    inferred: !!node.inferred,
    href: ctx.linker.href(node.id),
    flag: ctx.flags.get(node.id),
  };
}

// ---- Layer 1: System -------------------------------------------------------

export function renderSystem(ctx: LayerCtx): string {
  const { model } = ctx;
  const services = Object.values(model.nodes).filter((n) => n.kind === "service");
  const visibleModules = new Set<string>();

  const svcHtml = services
    .map((svc) => {
      const modules = Object.values(model.nodes).filter(
        (n) => n.kind === "module" && n.parent === svc.id,
      );
      const shown = modules.filter((m) => inFocus(ctx, m.id));
      if (!shown.length) return "";
      const svcChanged = shown.some((m) => ctx.flags.has(m.id));
      const mods = shown
        .map((m) => {
          visibleModules.add(m.id);
          registerMeta(ctx, m, [`module ${m.name}`, `${(model.files[m.loc?.file ?? ""]?.symbols.length ?? 0)} symbols`]);
          const flag = ctx.flags.get(m.id);
          const symCount = model.files[m.loc?.file ?? ""]?.symbols.length ?? 0;
          return `<div class="mod${flagClass(flag)}" data-node-id="${esc(m.id)}"><span class="mono">${esc(base(m.name))}</span><span class="m-meta">${symCount}</span></div>`;
        })
        .join("");
      return `<div class="svc${svcChanged ? "" : ""}" data-node-id="${esc(svc.id)}">
        <div class="svc-h"><span>${esc(svc.name)}</span><span class="svc-kind">service · ${shown.length}</span></div>
        <div class="mods">${mods}</div>
      </div>`;
    })
    .filter(Boolean)
    .join("");

  // Infra lane: externals / queues / databases (focused).
  const infra = Object.values(model.nodes)
    .filter((n) => /^(external|queue|database)$/.test(n.kind) && inFocus(ctx, n.id))
    .map((n) => {
      registerMeta(ctx, n, [`${n.kind}: ${n.name}`]);
      const flag = ctx.flags.get(n.id);
      return `<div class="infra${flagClass(flag)}" data-node-id="${esc(n.id)}"><span class="ico">${INFRA_ICON[n.kind] ?? "◆"}</span><span class="mono">${esc(n.name)}</span></div>`;
    })
    .join("");

  // Edges: import edges among visible modules (+ infra), marked hot if either end changed.
  for (const e of model.edges) {
    if (e.kind !== "imports") continue;
    const fromVisible = visibleModules.has(e.from);
    const toNode = model.nodes[e.to];
    const toVisible = visibleModules.has(e.to) || (toNode && /^(external|queue|database)$/.test(toNode.kind) && inFocus(ctx, e.to));
    if (fromVisible && toVisible) {
      const hot = ctx.flags.has(e.from) || ctx.flags.has(e.to);
      ctx.edges.push({ from: e.from, to: e.to, hot });
    }
  }

  if (!svcHtml && !infra) return `<div class="empty">No system-level structure in focus.</div>`;

  return `
  <div class="hint">Services and modules. Green = added, red = removed, yellow = modified, dashed purple = blast radius. Click a box for evidence &amp; code.</div>
  <div style="margin-bottom:8px"><button id="zoom-out">−</button> <button id="zoom-reset">reset</button> <button id="zoom-in">+</button></div>
  <div class="graph">
    <div id="graph-host">
      <svg class="edges" id="edge-svg"></svg>
      <div class="services">${svcHtml}</div>
      ${infra ? `<div class="infra-lane">${infra}</div>` : ""}
    </div>
  </div>`;
}

// ---- Layer 2: Design -------------------------------------------------------

export function renderDesign(ctx: LayerCtx, designChanges: DesignChange[] | null): string {
  const { model } = ctx;

  if (designChanges) {
    if (!designChanges.length)
      return `<div class="empty">No design-pattern changes detected in this change.</div>`;
    return designChanges
      .map((dc) => {
        const type = REGISTRY_BY_ID[dc.design.type];
        if (!type) return "";
        const rc: RenderContext = {
          model,
          partFlags: dc.parts,
          changed: true,
          link: (id) => ctx.linker.href(id),
        };
        registerMeta(ctx, model.nodes[dc.design.anchorId] ?? ghost(dc.design.anchorId, dc.design.title), dc.design.evidence);
        return `<div>${type.render(dc.design, rc)}<div class="hint" style="margin:4px 2px 14px">${esc(dc.summary)}</div></div>`;
      })
      .join("");
  }

  // Whole-model view: render all detected designs grouped by type.
  if (!model.designs.length) return `<div class="empty">No designs detected yet.</div>`;
  return model.designs
    .map((d) => {
      const type = REGISTRY_BY_ID[d.type];
      if (!type) return "";
      const rc: RenderContext = { model, partFlags: {}, changed: false, link: (id) => ctx.linker.href(id) };
      return type.render(d, rc);
    })
    .join("");
}

// ---- Layer 3: Flow ---------------------------------------------------------

export function renderFlow(ctx: LayerCtx, designChanges: DesignChange[] | null): string {
  const { model } = ctx;
  const parts: string[] = [];

  // API surfaces (routes).
  const apiChanges = designChanges?.filter((d) => d.design.type === "api-surface") ?? null;
  const apis = apiChanges ?? model.designs.filter((d) => d.type === "api-surface").map((d) => ({ design: d, parts: {}, summary: "", bucket: "requested" as const }));
  if (apis.length) {
    const html = apis
      .map((dc) => {
        const type = REGISTRY_BY_ID["api-surface"]!;
        const rc: RenderContext = { model, partFlags: dc.parts, changed: !!apiChanges, link: (id) => ctx.linker.href(id) };
        return type.render(dc.design, rc);
      })
      .join("");
    parts.push(`<h2 style="color:var(--muted);font-size:12px">Routes</h2>${html}`);
  }

  // Events: producers → event → consumers.
  const events = Object.values(model.nodes).filter((n) => n.kind === "event" && inFocus(ctx, n.id));
  if (events.length) {
    const rows = events
      .map((ev) => {
        registerMeta(ctx, ev, [`event: ${ev.name}`]);
        const producers = model.edges.filter((e) => e.kind === "produces" && e.to === ev.id).map((e) => base(model.nodes[e.from]?.name ?? ""));
        const consumers = model.edges.filter((e) => e.kind === "consumes" && e.from === ev.id).map((e) => base(model.nodes[e.to]?.name ?? ""));
        const flag = ctx.flags.get(ev.id);
        return `<div class="route-row${flagClass(flag)}" data-node-id="${esc(ev.id)}"><span class="route-method m-post">EVT</span><span class="route-path">${esc(ev.name)}</span><span class="m-meta" style="color:var(--muted);font-size:11px">${esc(producers.join(", ") || "—")} → ${esc(consumers.join(", ") || "—")}</span></div>`;
      })
      .join("");
    parts.push(`<h2 style="color:var(--muted);font-size:12px;margin-top:14px">Events</h2><div class="route-table">${rows}</div>`);
  }

  if (!parts.length) return `<div class="empty">No routes or events in focus.</div>`;
  return `<div class="hint">Request paths and event flow, cutting across services.</div>${parts.join("")}`;
}

// ---- Layer 4: Code ---------------------------------------------------------

export function renderCode(ctx: LayerCtx, changeset: ChangeSet | null): string {
  const { model } = ctx;
  if (!changeset) {
    // Whole-model view: biggest files.
    const files = Object.values(model.files).sort((a, b) => b.symbols.length - a.symbols.length).slice(0, 30);
    const rows = files
      .map((f) => `<div class="file"><div class="file-h"><a href="${esc(ctx.linker.href("mod:" + f.path))}">${esc(f.path)}</a><span class="stat">${f.symbols.length} symbols · ${f.loc} loc</span></div></div>`)
      .join("");
    return `<div class="hint">The code layer. Every node above drills down to real lines.</div>${rows}`;
  }

  if (!changeset.files.length) return `<div class="empty">No file changes.</div>`;
  const rows = changeset.files
    .map((f) => {
      const modId = "mod:" + f.path;
      const symbols = (model.files[f.path]?.symbols ?? [])
        .filter((sid) => ctx.flags.has(sid))
        .map((sid) => {
          const n = model.nodes[sid];
          const flag = ctx.flags.get(sid);
          return `<a class="sym-pill${flagClass(flag)}" href="${esc(ctx.linker.href(sid))}" data-node-id="${esc(sid)}">${esc(n?.name ?? sid)}</a>`;
        })
        .join("");
      const href = model.nodes[modId] ? ctx.linker.href(modId) : "#";
      return `<div class="file">
        <div class="file-h"><a href="${esc(href)}">${esc(f.path)}</a><span class="stat"><span class="plus">+${f.addedLines.length}</span> <span class="minus">−${f.removedLines.length}</span> · ${esc(f.status)}</span></div>
        ${symbols ? `<div class="file-symbols">${symbols}</div>` : ""}
      </div>`;
    })
    .join("");
  return `<div class="hint">The real diff, grounded in file paths and line counts. Secrets are never transcribed.</div>${rows}`;
}

// ---- helpers ---------------------------------------------------------------

function inFocus(ctx: LayerCtx, id: string): boolean {
  if (!ctx.focus) return true;
  return ctx.focus.has(id);
}

function base(name: string): string {
  return (name.split("/").pop() ?? name).replace(/^.*#/, "");
}

function ghost(id: string, title: string): AtlasNode {
  return { id, kind: "variable", name: title, layer: 2 };
}
