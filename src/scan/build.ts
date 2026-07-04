/**
 * Build the base layered model from extracted facts.
 *
 * Produces layer-1 (services/modules/externals/infra), layer-2 (symbols), and
 * the structural half of layer-3 (routes/events). Design detection (stores,
 * factories, entities, ...) runs as a separate pass over this base model.
 */
import fs from "node:fs";
import path from "node:path";
import {
  type AtlasEdge,
  type AtlasModel,
  type AtlasNode,
  type EdgeKind,
  emptyModel,
  type FileRecord,
  type Lang,
  type NodeKind,
  recomputeStats,
} from "../model/types.js";
import { langOf, sha1, toAbs, toRel } from "../util/paths.js";
import { walkSource, type WalkOptions } from "../util/walk.js";
import { classifyExternal, normalizePackage } from "./externals.js";
import type { FileFacts, SymbolFact } from "./facts.js";
import { parseFile } from "./parse.js";

export interface ScanResult {
  model: AtlasModel;
  facts: Record<string, FileFacts>;
}

/**
 * A source of files to scan. The default reads the working tree from disk; the
 * recap pipeline supplies an alternate source to reconstruct the "before" model
 * from git-blob content without touching disk.
 */
export interface ScanSource {
  root: string;
  name: string;
  files: string[];
  read(rel: string): string | null;
}

export function diskSource(root: string, opts: WalkOptions = {}): ScanSource {
  const abs = path.resolve(root);
  return {
    root: abs,
    name: path.basename(abs),
    files: walkSource(abs, opts),
    read(rel: string): string | null {
      try {
        return fs.readFileSync(toAbs(abs, rel), "utf8");
      } catch {
        return null;
      }
    },
  };
}

const SYMBOL_KIND_TO_NODE: Record<SymbolFact["kind"], NodeKind> = {
  function: "function",
  class: "class",
  interface: "interface",
  type: "type",
  enum: "enum",
  variable: "variable",
};

const SOURCE_ROOTS = new Set(["src", "app", "lib", "source", "pkg"]);
const MONOREPO_ROOTS = new Set(["packages", "apps", "services", "libs", "modules"]);

export function moduleId(rel: string): string {
  return `mod:${rel}`;
}
export function symbolId(rel: string, name: string): string {
  return `sym:${rel}#${name}`;
}
export function externalId(pkg: string): string {
  return `ext:${normalizePackage(pkg)}`;
}
export function serviceId(name: string): string {
  return `svc:${name}`;
}
export function routeId(method: string, routePath: string): string {
  return `route:${method} ${routePath}`;
}
export function eventId(name: string): string {
  return `event:${name}`;
}

export function serviceOf(rel: string): string {
  const dirs = rel.split("/").slice(0, -1);
  if (dirs.length === 0) return "root";
  let i = 0;
  while (i < dirs.length && SOURCE_ROOTS.has(dirs[i])) i++;
  if (i < dirs.length) {
    if (MONOREPO_ROOTS.has(dirs[i]) && dirs[i + 1]) return dirs[i + 1];
    return dirs[i];
  }
  return "root";
}

export function buildBaseModel(root: string, opts: WalkOptions = {}): ScanResult {
  return buildModelFromSource(diskSource(root, opts));
}

export function buildModelFromSource(source: ScanSource): ScanResult {
  const files = source.files;
  const model = emptyModel(source.root, source.name, "0.1.0");
  const facts: Record<string, FileFacts> = {};

  // Pass 1: parse each file; create module + symbol nodes; file records.
  const exportsByFile = new Map<string, Map<string, string>>();
  for (const rel of files) {
    const lang = langOf(rel) as Lang | null;
    if (!lang) continue;
    const text = source.read(rel);
    if (text == null) continue;
    let ff: FileFacts;
    try {
      ff = parseFile(rel, text, lang);
    } catch {
      // A parser failure must never abort the whole scan — record an empty file.
      ff = { path: rel, lang, loc: text.split("\n").length, symbols: [], imports: [], routes: [], events: [], signals: [] };
    }
    facts[rel] = ff;

    addNode(model, {
      id: moduleId(rel),
      kind: "module",
      name: rel,
      layer: 1,
      loc: { file: rel, startLine: 1, endLine: ff.loc },
    });

    const nameMap = new Map<string, string>();
    const symbolIds: string[] = [];
    for (const s of ff.symbols) {
      const id = symbolId(rel, s.name);
      addNode(model, {
        id,
        kind: SYMBOL_KIND_TO_NODE[s.kind],
        name: s.name,
        layer: 2,
        parent: moduleId(rel),
        exported: s.exported,
        loc: { file: rel, startLine: s.startLine, endLine: s.endLine },
        signals: s.signals.length ? s.signals : undefined,
        meta: fieldMeta(s),
      });
      addEdge(model, moduleId(rel), id, "contains", { file: rel, startLine: s.startLine, endLine: s.endLine });
      symbolIds.push(id);
      if (s.exported) nameMap.set(s.name, id);
    }
    exportsByFile.set(rel, nameMap);

    const record: FileRecord = {
      path: rel,
      lang,
      hash: sha1(text),
      symbols: symbolIds,
      loc: ff.loc,
    };
    model.files[rel] = record;
  }

  const fileSet = new Set(Object.keys(model.files));

  // Pass 2: services, imports, calls, routes, events.
  buildServices(model);
  buildImports(model, facts, fileSet);
  buildCalls(model, facts, fileSet, exportsByFile);
  buildRoutesAndEvents(model, facts);

  recomputeStats(model);
  return { model, facts };
}

function fieldMeta(s: SymbolFact): Record<string, unknown> | undefined {
  const meta: Record<string, unknown> = {};
  if (s.fields.length) meta.fields = s.fields;
  if (s.produces.length) meta.produces = s.produces;
  if (s.bases.length) meta.bases = s.bases;
  if (s.decorators.length) meta.decorators = s.decorators;
  return Object.keys(meta).length ? meta : undefined;
}

function buildServices(model: AtlasModel): void {
  const seen = new Set<string>();
  for (const node of Object.values(model.nodes)) {
    if (node.kind !== "module" || !node.loc) continue;
    const svc = serviceOf(node.loc.file);
    const sid = serviceId(svc);
    if (!seen.has(sid)) {
      seen.add(sid);
      addNode(model, { id: sid, kind: "service", name: svc, layer: 1 });
    }
    node.parent = sid;
    addEdge(model, sid, node.id, "contains");
  }
}

function buildImports(
  model: AtlasModel,
  facts: Record<string, FileFacts>,
  fileSet: Set<string>,
): void {
  for (const [rel, ff] of Object.entries(facts)) {
    for (const imp of ff.imports) {
      if (imp.external) {
        const kind = classifyExternal(imp.source);
        const id = externalId(imp.source);
        ensureExternal(model, id, normalizePackage(imp.source), kind);
        addEdge(model, moduleId(rel), id, "imports", { file: rel, startLine: imp.line, endLine: imp.line });
      } else {
        const target = resolveInternalImport(rel, imp.source, ff.lang, fileSet);
        if (target) {
          addEdge(model, moduleId(rel), moduleId(target), "imports", {
            file: rel,
            startLine: imp.line,
            endLine: imp.line,
          });
        }
      }
    }
  }
}

function buildCalls(
  model: AtlasModel,
  facts: Record<string, FileFacts>,
  fileSet: Set<string>,
  exportsByFile: Map<string, Map<string, string>>,
): void {
  for (const [rel, ff] of Object.entries(facts)) {
    const localNames = new Map<string, string>();
    for (const s of ff.symbols) localNames.set(s.name, symbolId(rel, s.name));
    // Which internal file does each imported name resolve to?
    const importTargets = new Map<string, string>(); // name -> file
    for (const imp of ff.imports) {
      if (imp.external) continue;
      const target = resolveInternalImport(rel, imp.source, ff.lang, fileSet);
      if (!target) continue;
      for (const n of imp.names) if (n !== "*" && n !== "default") importTargets.set(n, target);
    }

    for (const s of ff.symbols) {
      const fromId = symbolId(rel, s.name);
      for (const callName of s.calls) {
        if (callName === s.name) continue; // ignore self-recursion noise
        let toId: string | undefined = localNames.get(callName);
        if (!toId) {
          const tf = importTargets.get(callName);
          if (tf) toId = exportsByFile.get(tf)?.get(callName);
        }
        if (toId && toId !== fromId) {
          addEdge(model, fromId, toId, "calls", undefined, /*inferred*/ true);
        }
      }
    }
  }
}

function buildRoutesAndEvents(model: AtlasModel, facts: Record<string, FileFacts>): void {
  for (const [rel, ff] of Object.entries(facts)) {
    for (const r of ff.routes) {
      const id = routeId(r.method, r.routePath);
      if (!model.nodes[id]) {
        addNode(model, {
          id,
          kind: "route",
          name: `${r.method} ${r.routePath}`,
          layer: 3,
          loc: { file: rel, startLine: r.line, endLine: r.line },
          signals: [`framework:${r.framework}`],
        });
      }
      addEdge(model, serviceId(serviceOf(rel)), id, "routes", { file: rel, startLine: r.line, endLine: r.line });
      if (r.handler) {
        const handlerBase = r.handler.split(".")[0];
        const handlerId = symbolId(rel, handlerBase);
        if (model.nodes[handlerId]) {
          addEdge(model, id, handlerId, "routes", { file: rel, startLine: r.line, endLine: r.line });
        }
      }
    }
    for (const e of ff.events) {
      const id = eventId(e.name);
      if (!model.nodes[id]) {
        addNode(model, { id, kind: "event", name: e.name, layer: 3, inferred: true });
      }
      const kind: EdgeKind = e.direction === "produce" ? "produces" : "consumes";
      const from = moduleId(rel);
      if (e.direction === "produce") {
        addEdge(model, from, id, kind, { file: rel, startLine: e.line, endLine: e.line }, true);
      } else {
        addEdge(model, id, from, kind, { file: rel, startLine: e.line, endLine: e.line }, true);
      }
    }
  }
}

// ---- import resolution -----------------------------------------------------

const TS_EXTS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];
const TS_INDEX = ["/index.ts", "/index.tsx", "/index.js", "/index.jsx"];

export function resolveInternalImport(
  fromRel: string,
  source: string,
  lang: Lang,
  fileSet: Set<string>,
): string | null {
  if (lang === "py") return resolvePyImport(fromRel, source, fileSet);
  return resolveTsImport(fromRel, source, fileSet);
}

function resolveTsImport(fromRel: string, source: string, fileSet: Set<string>): string | null {
  const baseDir = posixDirname(fromRel);
  const joined = posixJoin(baseDir, source);
  for (const ext of TS_EXTS) {
    const cand = joined + ext;
    if (fileSet.has(cand)) return cand;
  }
  for (const idx of TS_INDEX) {
    const cand = joined + idx;
    if (fileSet.has(cand)) return cand;
  }
  return null;
}

function resolvePyImport(fromRel: string, source: string, fileSet: Set<string>): string | null {
  if (source.startsWith(".")) {
    // relative: count leading dots
    let dots = 0;
    while (dots < source.length && source[dots] === ".") dots++;
    const rest = source.slice(dots).replace(/\./g, "/");
    let dir = posixDirname(fromRel);
    for (let i = 1; i < dots; i++) dir = posixDirname(dir);
    const base = rest ? posixJoin(dir, rest) : dir;
    return firstExisting(base, fileSet);
  }
  // absolute-ish: from root
  const asPath = source.replace(/\./g, "/");
  return firstExisting(asPath, fileSet);
}

function firstExisting(base: string, fileSet: Set<string>): string | null {
  const cands = [`${base}.py`, `${base}/__init__.py`, base];
  for (const c of cands) if (fileSet.has(c)) return c;
  return null;
}

function posixDirname(p: string): string {
  const idx = p.lastIndexOf("/");
  return idx === -1 ? "" : p.slice(0, idx);
}

function posixJoin(a: string, b: string): string {
  const combined = (a ? a + "/" : "") + b;
  const parts: string[] = [];
  for (const seg of combined.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

// ---- graph mutation helpers ------------------------------------------------

export function addNode(model: AtlasModel, node: AtlasNode): AtlasNode {
  if (!model.nodes[node.id]) model.nodes[node.id] = node;
  return model.nodes[node.id];
}

function ensureExternal(model: AtlasModel, id: string, name: string, kind: NodeKind): void {
  if (!model.nodes[id]) {
    addNode(model, { id, kind, name, layer: 1, inferred: kind !== "external" });
  }
}

const edgeKey = (from: string, kind: string, to: string): string => `${from}|${kind}|${to}`;

/** O(1) edge-dedup index per model, so repeated addEdge stays linear overall. */
const edgeIndex = new WeakMap<AtlasModel, Set<string>>();
function edgeSet(model: AtlasModel): Set<string> {
  let set = edgeIndex.get(model);
  if (!set) {
    set = new Set(model.edges.map((e) => e.id));
    edgeIndex.set(model, set);
  }
  return set;
}

export function addEdge(
  model: AtlasModel,
  from: string,
  to: string,
  kind: EdgeKind,
  loc?: { file: string; startLine: number; endLine: number },
  inferred = false,
): void {
  const id = edgeKey(from, kind, to);
  const set = edgeSet(model);
  if (set.has(id)) return;
  const edge: AtlasEdge = { id, from, to, kind };
  if (loc) edge.loc = loc;
  if (inferred) edge.inferred = true;
  model.edges.push(edge);
  set.add(id);
}

void toRel; // kept for symmetry with paths util; not needed here
