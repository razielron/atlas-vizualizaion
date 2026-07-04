/**
 * Build a Recap: the annotated view of one change on the model.
 *
 * Pipeline: map hunks → symbols, split requested / side-effect, compute the
 * blast radius from dependency edges, diff designs, classify altitude, apply the
 * proportionality gate, and assemble a grounded change narrative.
 */
import type {
  Altitude,
  ChangeFlag,
  ChangeSet,
  DesignChange,
  FileChange,
  IntentBucket,
  NarrativeStep,
  NodeChange,
  Recap,
} from "../model/change.js";
import type { AtlasEdge, AtlasModel } from "../model/types.js";
import { recomputeStats } from "../model/types.js";
import { type IntentMatcher, makeIntentMatcher, type IntentSpec } from "../diff/intent.js";
import { diffDesign, REGISTRY_BY_ID } from "../registry/index.js";
import { moduleId } from "../scan/build.js";

export interface RecapResult {
  recap: Recap;
  /** afterModel augmented with ghost (removed) nodes so everything renders. */
  renderModel: AtlasModel;
  designChanges: DesignChange[];
}

export interface RecapOptions {
  intent?: IntentSpec;
  /** The previously-persisted model, used to detect drift (spec §10). */
  persistedModel?: AtlasModel | null;
  /** Cap on blast-radius nodes surfaced (rest summarized). */
  blastCap?: number;
}

export function buildRecap(
  afterModel: AtlasModel,
  beforeModel: AtlasModel | null,
  changeset: ChangeSet,
  opts: RecapOptions = {},
): RecapResult {
  const matcher = makeIntentMatcher(opts.intent);
  const renderModel = structuredClone(afterModel);

  const changedPaths = new Set<string>();
  for (const f of changeset.files) {
    changedPaths.add(f.path);
    if (f.oldPath) changedPaths.add(f.oldPath);
  }

  // 1. Direct node changes.
  const nodeChanges = new Map<string, NodeChange>();
  const set = (id: string, flag: ChangeFlag, reason: string): void => {
    if (!renderModel.nodes[id]) return;
    const existing = nodeChanges.get(id);
    if (existing && flagRank(existing.flag) >= flagRank(flag)) return;
    nodeChanges.set(id, { nodeId: id, flag, bucket: "requested", reason });
  };

  const unmappedFiles: string[] = [];
  for (const change of changeset.files) {
    mapFileChange(change, afterModel, beforeModel, renderModel, set, unmappedFiles);
  }

  // 2. Blast radius — reverse dependents not directly changed.
  const directIds = new Set(nodeChanges.keys());
  const blast = computeBlastRadius(afterModel, beforeModel, directIds, opts.blastCap ?? 60);
  for (const b of blast) {
    if (!nodeChanges.has(b.nodeId)) {
      nodeChanges.set(b.nodeId, { nodeId: b.nodeId, flag: "blast", bucket: "blast", reason: b.reason });
    }
  }

  // 3. Intent buckets.
  for (const nc of nodeChanges.values()) {
    if (nc.flag === "blast") {
      nc.bucket = "blast";
      continue;
    }
    const file = renderModel.nodes[nc.nodeId]?.loc?.file;
    nc.bucket = matcher.provided && file && !matcher.matches(file) ? "sideEffect" : "requested";
  }

  // 4. Design changes.
  const designChanges = beforeModel
    ? diffAllDesigns(afterModel, beforeModel, matcher)
    : [];

  // 5. Altitude + proportionality.
  const altitude = classifyAltitude(afterModel, beforeModel, changeset, [...nodeChanges.values()], designChanges);
  const magnitude = changeMagnitude(changeset);
  const prop = proportionality(altitude, changeset, [...nodeChanges.values()], designChanges, magnitude);

  // 6. Narrative.
  const narrative = buildNarrative(renderModel, [...nodeChanges.values()], designChanges, matcher);

  // 7. Drift detection.
  const driftedFiles = detectDrift(opts.persistedModel ?? null, afterModel, changedPaths);

  recomputeStats(renderModel);

  const recap: Recap = {
    changeset,
    altitude,
    proportional: prop.proportional,
    proportionalReason: prop.reason,
    nodeChanges: [...nodeChanges.values()],
    designChanges,
    narrative,
    intent: {
      provided: matcher.provided,
      description: matcher.description,
      requested: bucketIds([...nodeChanges.values()], "requested"),
      sideEffects: bucketIds([...nodeChanges.values()], "sideEffect"),
      blast: bucketIds([...nodeChanges.values()], "blast"),
    },
    unmappedFiles,
    driftedFiles,
  };

  return { recap, renderModel, designChanges };
}

// ---- 1. mapping ------------------------------------------------------------

function mapFileChange(
  change: FileChange,
  afterModel: AtlasModel,
  beforeModel: AtlasModel | null,
  renderModel: AtlasModel,
  set: (id: string, flag: ChangeFlag, reason: string) => void,
  unmapped: string[],
): void {
  const path = change.path;

  if (change.status === "deleted") {
    // Splice ghost nodes from the before-model so removals render.
    if (beforeModel) {
      const rec = beforeModel.files[path];
      if (rec) {
        spliceGhost(beforeModel, renderModel, moduleId(path));
        set(moduleId(path), "removed", `file deleted`);
        for (const sid of rec.symbols) {
          spliceGhost(beforeModel, renderModel, sid);
          set(sid, "removed", `removed with ${path}`);
        }
        return;
      }
    }
    unmapped.push(path);
    return;
  }

  const afterRec = afterModel.files[path];
  if (!afterRec) {
    unmapped.push(path);
    return;
  }

  if (change.status === "added") {
    set(moduleId(path), "added", `new file (${afterRec.symbols.length} symbols)`);
    for (const sid of afterRec.symbols) set(sid, "added", `added in new file ${path}`);
    return;
  }

  // modified / renamed
  set(moduleId(path), "modified", `${path} changed`);
  const beforePath = change.oldPath ?? path;
  const beforeNames = symbolNames(beforeModel, beforePath);
  const afterNames = symbolNames(afterModel, path);

  for (const sid of afterRec.symbols) {
    const node = afterModel.nodes[sid];
    if (!node?.loc) continue;
    const name = node.name;
    if (beforeModel && !beforeNames.has(name)) {
      set(sid, "added", `new symbol in ${path}`);
    } else if (overlaps(node.loc.startLine, node.loc.endLine, change.addedLines)) {
      set(sid, "modified", `edited at ${path}:${node.loc.startLine}`);
    }
  }
  // Symbols present before but gone now → removed (ghost from before-model).
  if (beforeModel) {
    for (const name of beforeNames) {
      if (afterNames.has(name)) continue;
      const gid = `sym:${beforePath}#${name}`;
      spliceGhost(beforeModel, renderModel, gid);
      set(gid, "removed", `removed from ${path}`);
    }
  }
}

function spliceGhost(from: AtlasModel, into: AtlasModel, nodeId: string): void {
  if (into.nodes[nodeId]) return;
  const node = from.nodes[nodeId];
  if (!node) return;
  into.nodes[nodeId] = { ...node, meta: { ...node.meta, ghost: true } };
}

function symbolNames(model: AtlasModel | null, path: string): Set<string> {
  const rec = model?.files[path];
  if (!rec || !model) return new Set();
  return new Set(rec.symbols.map((id) => model.nodes[id]?.name).filter(Boolean) as string[]);
}

function overlaps(start: number, end: number, lines: number[]): boolean {
  for (const l of lines) if (l >= start && l <= end) return true;
  return false;
}

// ---- 2. blast radius -------------------------------------------------------

interface BlastHit {
  nodeId: string;
  reason: string;
}

function computeBlastRadius(
  afterModel: AtlasModel,
  beforeModel: AtlasModel | null,
  directIds: Set<string>,
  cap: number,
): BlastHit[] {
  const hits = new Map<string, string>();
  const edges: AtlasEdge[] = [...afterModel.edges];
  if (beforeModel) edges.push(...beforeModel.edges);

  // Which modules did the direct changes touch?
  const changedModules = new Set<string>();
  for (const id of directIds) {
    const node = afterModel.nodes[id] ?? beforeModel?.nodes[id];
    if (!node) continue;
    if (node.kind === "module") changedModules.add(id);
    else if (node.parent) changedModules.add(node.parent);
  }

  for (const e of edges) {
    if (e.kind === "imports" && changedModules.has(e.to) && !directIds.has(e.from)) {
      const importer = afterModel.nodes[e.from];
      if (importer) hits.set(e.from, `imports changed module ${short(afterModel.nodes[e.to]?.name)}`);
    }
    if (e.kind === "calls" && directIds.has(e.to) && !directIds.has(e.from)) {
      const caller = afterModel.nodes[e.from];
      if (caller) hits.set(e.from, `calls changed ${short(afterModel.nodes[e.to]?.name)}`);
    }
    if (e.kind === "routes" && directIds.has(e.to) && !directIds.has(e.from)) {
      if (afterModel.nodes[e.from]) hits.set(e.from, `routes to changed handler`);
    }
  }

  const out: BlastHit[] = [];
  for (const [nodeId, reason] of hits) {
    if (directIds.has(nodeId)) continue;
    out.push({ nodeId, reason });
    if (out.length >= cap) break;
  }
  return out;
}

// ---- 4. design diffs -------------------------------------------------------

function diffAllDesigns(
  afterModel: AtlasModel,
  beforeModel: AtlasModel,
  matcher: IntentMatcher,
): DesignChange[] {
  const beforeById = new Map(beforeModel.designs.map((d) => [d.id, d]));
  const afterById = new Map(afterModel.designs.map((d) => [d.id, d]));
  const out: DesignChange[] = [];

  for (const after of afterModel.designs) {
    const type = REGISTRY_BY_ID[after.type];
    if (!type) continue;
    const before = beforeById.get(after.id);
    const { parts, changed, display } = diffDesign(type, before, after);
    const isNew = !before;
    if (!changed && !isNew) continue;
    if (isNew && !changed) continue; // new but empty — skip
    out.push({
      design: display,
      parts,
      summary: isNew
        ? `New ${type.title.toLowerCase()} \`${after.title}\`.`
        : type.summarize(display, parts),
      bucket: designBucket(after.anchorId, afterModel, matcher),
    });
  }

  // Removed designs (present before, gone now).
  for (const before of beforeModel.designs) {
    if (afterById.has(before.id)) continue;
    const type = REGISTRY_BY_ID[before.type];
    if (!type) continue;
    const parts: Record<string, ChangeFlag> = {};
    for (const p of type.parts)
      for (const item of (before.data[p.key] as string[]) ?? []) parts[`${p.key}:${item}`] = "removed";
    out.push({
      design: before,
      parts,
      summary: `Removed ${type.title.toLowerCase()} \`${before.title}\`.`,
      bucket: designBucket(before.anchorId, beforeModel, matcher),
    });
  }
  return out;
}

function designBucket(anchorId: string, model: AtlasModel, matcher: IntentMatcher): IntentBucket {
  const file = model.nodes[anchorId]?.loc?.file;
  return matcher.provided && file && !matcher.matches(file) ? "sideEffect" : "requested";
}

// ---- 5. altitude + proportionality ----------------------------------------

function classifyAltitude(
  afterModel: AtlasModel,
  beforeModel: AtlasModel | null,
  changeset: ChangeSet,
  nodeChanges: NodeChange[],
  designChanges: DesignChange[],
): Altitude {
  const direct = nodeChanges.filter((n) => n.flag !== "blast");
  if (!direct.length && !designChanges.length) return "none";

  const kinds = new Set<string>();
  for (const nc of direct) {
    const node = afterModel.nodes[nc.nodeId] ?? beforeModel?.nodes[nc.nodeId];
    if (node) kinds.add(`${node.kind}:${nc.flag}`);
  }

  const structural =
    changeset.files.some((f) => f.status === "added" || f.status === "deleted") ||
    [...kinds].some((k) => /^(service|module|external|queue|database):(added|removed)/.test(k)) ||
    hasNewExternalDep(afterModel, beforeModel);
  if (structural) return "system";

  if (designChanges.length) return "design";

  const flow =
    [...kinds].some((k) => /^(route|event):/.test(k)) ||
    direct.some((n) => afterModel.nodes[n.nodeId]?.layer === 3) ||
    spansMultipleServices(afterModel, direct);
  if (flow) return "flow";

  return "code";
}

function hasNewExternalDep(afterModel: AtlasModel, beforeModel: AtlasModel | null): boolean {
  if (!beforeModel) return false;
  const beforeExt = new Set(
    beforeModel.edges.filter((e) => e.kind === "imports" && e.to.startsWith("ext:")).map((e) => e.id),
  );
  return afterModel.edges.some(
    (e) => e.kind === "imports" && e.to.startsWith("ext:") && !beforeExt.has(e.id),
  );
}

function spansMultipleServices(model: AtlasModel, changes: NodeChange[]): boolean {
  const services = new Set<string>();
  for (const c of changes) {
    let node = model.nodes[c.nodeId];
    while (node && node.kind !== "service" && node.parent) node = model.nodes[node.parent];
    if (node?.kind === "service") services.add(node.id);
  }
  return services.size > 1;
}

function changeMagnitude(changeset: ChangeSet): { lines: number; files: number } {
  let lines = 0;
  for (const f of changeset.files) lines += f.addedLines.length + f.removedLines.length;
  return { lines, files: changeset.files.length };
}

function proportionality(
  altitude: Altitude,
  _changeset: ChangeSet,
  nodeChanges: NodeChange[],
  designChanges: DesignChange[],
  magnitude: { lines: number; files: number },
): { proportional: boolean; reason: string } {
  const direct = nodeChanges.filter((n) => n.flag !== "blast");
  if (altitude === "none" || (!direct.length && !designChanges.length)) {
    return { proportional: false, reason: "No structural, design, or flow impact — no diagram warranted." };
  }
  if (
    altitude === "code" &&
    !designChanges.length &&
    magnitude.files <= 1 &&
    magnitude.lines <= 8
  ) {
    return {
      proportional: false,
      reason: `Small in-file edit (${magnitude.lines} lines, 1 file) — below the diagram threshold.`,
    };
  }
  return { proportional: true, reason: `${altitude}-level change across ${magnitude.files} file(s).` };
}

// ---- 6. narrative ----------------------------------------------------------

function buildNarrative(
  model: AtlasModel,
  nodeChanges: NodeChange[],
  designChanges: DesignChange[],
  matcher: IntentMatcher,
): NarrativeStep[] {
  const steps: Omit<NarrativeStep, "order">[] = [];
  const direct = nodeChanges.filter((n) => n.flag !== "blast");

  // System: new/removed modules & externals.
  const newModules = direct.filter((n) => model.nodes[n.nodeId]?.kind === "module" && n.flag === "added");
  for (const m of newModules) {
    steps.push({ text: `New module \`${short(model.nodes[m.nodeId]?.name)}\` added.`, nodeIds: [m.nodeId] });
  }
  const newExternals = direct.filter(
    (n) => n.flag === "added" && /^(external|queue|database)$/.test(model.nodes[n.nodeId]?.kind ?? ""),
  );
  for (const e of newExternals) {
    steps.push({ text: `New dependency: \`${model.nodes[e.nodeId]?.name}\`.`, nodeIds: [e.nodeId] });
  }

  // Design: one step per design change (already grounded summaries).
  for (const dc of designChanges) {
    steps.push({ text: dc.summary, nodeIds: dc.design.nodeIds.slice(0, 6) });
  }

  // Flow: routes/events.
  const flowNodes = direct.filter((n) => /^(route|event)$/.test(model.nodes[n.nodeId]?.kind ?? ""));
  for (const f of flowNodes) {
    const node = model.nodes[f.nodeId];
    const verb = f.flag === "added" ? "added" : f.flag === "removed" ? "removed" : "changed";
    steps.push({ text: `Flow ${verb}: \`${node?.name}\`.`, nodeIds: [f.nodeId] });
  }

  // Blast: aggregate.
  const blast = nodeChanges.filter((n) => n.flag === "blast");
  if (blast.length) {
    const names = blast.slice(0, 5).map((b) => short(model.nodes[b.nodeId]?.name)).filter(Boolean);
    const more = blast.length > names.length ? ` +${blast.length - names.length} more` : "";
    steps.push({
      text: `Blast radius: ${blast.length} node(s) reference changed code (${names.join(", ")}${more}).`,
      nodeIds: blast.map((b) => b.nodeId).slice(0, 12),
      inferred: true,
    });
  }

  // Side effects: outside requested scope.
  if (matcher.provided) {
    const side = direct.filter((n) => n.bucket === "sideEffect");
    const files = [...new Set(side.map((n) => model.nodes[n.nodeId]?.loc?.file).filter(Boolean))] as string[];
    if (files.length) {
      steps.push({
        text: `Outside the requested scope: ${files.length} file(s) also changed — ${files.slice(0, 4).join(", ")}.`,
        nodeIds: side.map((n) => n.nodeId).slice(0, 12),
      });
    }
  }

  return steps.map((s, i) => ({ order: i + 1, ...s }));
}

// ---- 7. drift --------------------------------------------------------------

function detectDrift(
  persisted: AtlasModel | null,
  afterModel: AtlasModel,
  changedPaths: Set<string>,
): string[] {
  if (!persisted) return [];
  const drift: string[] = [];
  for (const [path, rec] of Object.entries(afterModel.files)) {
    if (changedPaths.has(path)) continue;
    const prev = persisted.files[path];
    if (prev && prev.hash !== rec.hash) drift.push(path);
  }
  return drift.sort();
}

// ---- helpers ---------------------------------------------------------------

function bucketIds(changes: NodeChange[], bucket: IntentBucket): string[] {
  return changes.filter((c) => c.bucket === bucket).map((c) => c.nodeId);
}

function flagRank(flag: ChangeFlag): number {
  return { added: 3, removed: 3, modified: 2, blast: 1 }[flag];
}

function short(name: string | undefined): string {
  if (!name) return "";
  const base = name.split("/").pop() ?? name;
  return base.replace(/\.[jt]sx?$/, "").replace(/\.py$/, "").replace(/^.*#/, "");
}
