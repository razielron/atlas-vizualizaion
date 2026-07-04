/**
 * Types describing a *change* to the model — the output of the recap pipeline.
 * These are separate from the persistent model (types.ts): the model is the map,
 * a Recap is an annotated view of one change on that map.
 */
import type { DesignInstance } from "./types.js";

export type FileStatus = "added" | "modified" | "deleted" | "renamed";

export interface Hunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
}

export interface FileChange {
  path: string; // new path (or old path if deleted)
  oldPath?: string; // set when renamed
  status: FileStatus;
  hunks: Hunk[];
  /** Line numbers (in the new file) that were added. */
  addedLines: number[];
  /** Line numbers (in the old file) that were removed. */
  removedLines: number[];
  /** True if the diff for this file was suppressed (binary/too large). */
  suppressed?: boolean;
}

export interface ChangeSet {
  base: string; // git ref or "WORKTREE"
  head: string; // git ref or "WORKTREE"
  files: FileChange[];
}

/** How a node was touched by the change. */
export type ChangeFlag = "added" | "removed" | "modified" | "blast";

/** Which intent bucket a change falls into (spec §4 "Intent split"). */
export type IntentBucket = "requested" | "sideEffect" | "blast";

export interface NodeChange {
  nodeId: string;
  flag: ChangeFlag;
  bucket: IntentBucket;
  /** Grounded explanation: which file/lines drove this. */
  reason: string;
}

export interface DesignChange {
  design: DesignInstance;
  /** Design-type-specific summary of what changed, produced by the diff semantics. */
  summary: string;
  /** Structured, per-part change flags, e.g. { "action:addTodo": "added" }. */
  parts: Record<string, ChangeFlag>;
  /** The intent bucket the design as a whole falls into. */
  bucket: IntentBucket;
}

export interface NarrativeStep {
  order: number;
  text: string;
  /** Node ids this step highlights, for the "visual story" walkthrough. */
  nodeIds: string[];
  /** True if this sentence contains inferred (non-extracted) claims. */
  inferred?: boolean;
}

/** The altitude a change rises to — drives proportionality (spec §6.3, §7). */
export type Altitude = "none" | "code" | "flow" | "design" | "system";

export interface Recap {
  changeset: ChangeSet;
  altitude: Altitude;
  /** False when the change is too small to warrant a diagram (proportionality). */
  proportional: boolean;
  proportionalReason: string;
  nodeChanges: NodeChange[];
  designChanges: DesignChange[];
  narrative: NarrativeStep[];
  intent: {
    /** Whether the user described what they asked for. When false, direct
     * changes are shown as one "Changes" bucket rather than requested/side-effect. */
    provided: boolean;
    description?: string;
    requested: string[]; // node ids
    sideEffects: string[]; // node ids
    blast: string[]; // node ids
  };
  /** Files that changed but map to no known symbol (still surfaced, never hidden). */
  unmappedFiles: string[];
  /** Files whose on-disk content diverged from the stored model (drift). */
  driftedFiles: string[];
}
