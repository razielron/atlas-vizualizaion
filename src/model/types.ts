/**
 * The Atlas persistent, layered model.
 *
 * This file is the single shared contract for the whole system. Everything the
 * scanner extracts, the registry detects, and the renderer draws flows through
 * these types.
 *
 * Grounding rule (see product spec §7): every structured element here is derived
 * mechanically from real source. Anything the tool *inferred* rather than
 * *extracted* carries `inferred: true`.
 */

/** Schema version of the persisted model. Bump on breaking shape changes. */
export const MODEL_SCHEMA_VERSION = 1;

/** The four zoomable layers. Layer 4 (code) is the diff view, not a stored node layer. */
export type Layer = 1 | 2 | 3;

export const LAYER_NAMES: Record<Layer, string> = {
  1: "System",
  2: "Design",
  3: "Flow",
};

export type NodeKind =
  // Layer 1 — system
  | "service"
  | "module"
  | "package"
  | "external"
  | "queue"
  | "database"
  // Layer 2 — design (symbols + detected designs)
  | "function"
  | "class"
  | "interface"
  | "type"
  | "enum"
  | "variable"
  | "store"
  | "factory"
  | "entity"
  // Layer 3 — flow
  | "route"
  | "event";

export type EdgeKind =
  | "contains" // module contains symbol; service contains module
  | "imports" // module imports module/external
  | "calls" // symbol calls symbol
  | "produces" // symbol produces/emits an event or writes a queue
  | "consumes" // symbol consumes/handles an event or reads a queue
  | "reads" // symbol reads a database/store
  | "writes" // symbol writes a database/store
  | "routes"; // route maps to a handler symbol

export interface SourceLoc {
  file: string; // repo-relative, forward-slashed
  startLine: number; // 1-based, inclusive
  endLine: number; // 1-based, inclusive
}

export interface AtlasNode {
  /** Stable id. Conventions: `mod:<path>`, `sym:<path>#<name>`, `ext:<pkg>`, `svc:<dir>`. */
  id: string;
  kind: NodeKind;
  name: string;
  layer: Layer;
  loc?: SourceLoc;
  /** Containing node id (module for a symbol, service for a module). */
  parent?: string;
  exported?: boolean;
  /** Detection signals that produced/classified this node — grounded evidence. */
  signals?: string[];
  /** True if this node was inferred, not directly extracted from source. */
  inferred?: boolean;
  /** Free-form structured extras (design-specific). */
  meta?: Record<string, unknown>;
}

export interface AtlasEdge {
  id: string;
  from: string;
  to: string;
  kind: EdgeKind;
  loc?: SourceLoc;
  inferred?: boolean;
}

/**
 * A detected instance of a design type from the Visualization Registry.
 * `data` is the design-specific structured payload (state shape, product family,
 * route table, ...), always mechanically extracted.
 */
export interface DesignInstance {
  id: string;
  /** Registry design-type id, e.g. "store", "factory", "api-surface". */
  type: string;
  title: string;
  /** Node ids that constitute this design. */
  nodeIds: string[];
  /** Anchor node — the primary node the design centers on (e.g. the store symbol). */
  anchorId: string;
  confidence: number; // 0..1
  /** Grounded, human-readable evidence for why this design was detected. */
  evidence: string[];
  data: Record<string, unknown>;
}

export interface FileRecord {
  path: string;
  lang: Lang;
  /** Content hash — lets a run detect files that changed outside the skill. */
  hash: string;
  /** Node ids defined in this file. */
  symbols: string[];
  loc: number; // line count
}

export type Lang = "ts" | "tsx" | "js" | "jsx" | "py";

export interface AtlasModel {
  schemaVersion: number;
  atlasVersion: string;
  /** ISO timestamp of last build/update. */
  updatedAt: string;
  repo: {
    root: string; // absolute
    name: string;
  };
  /** Git revision the model reflects, if known. */
  revision: string | null;
  stats: {
    files: number;
    nodes: number;
    edges: number;
    designs: number;
  };
  nodes: Record<string, AtlasNode>;
  edges: AtlasEdge[];
  designs: DesignInstance[];
  files: Record<string, FileRecord>;
}

export function emptyModel(root: string, name: string, atlasVersion: string): AtlasModel {
  return {
    schemaVersion: MODEL_SCHEMA_VERSION,
    atlasVersion,
    updatedAt: new Date().toISOString(),
    repo: { root, name },
    revision: null,
    stats: { files: 0, nodes: 0, edges: 0, designs: 0 },
    nodes: {},
    edges: [],
    designs: [],
    files: {},
  };
}

export function recomputeStats(model: AtlasModel): void {
  model.stats = {
    files: Object.keys(model.files).length,
    nodes: Object.keys(model.nodes).length,
    edges: model.edges.length,
    designs: model.designs.length,
  };
}
