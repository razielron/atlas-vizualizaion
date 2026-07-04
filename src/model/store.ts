import fs from "node:fs";
import path from "node:path";
import { type AtlasModel, MODEL_SCHEMA_VERSION, recomputeStats } from "./types.js";

/** Location of the persistent, in-repo model. */
export const ATLAS_DIR = ".atlas";
export const MODEL_FILE = "model.json";
export const HISTORY_DIR = "history";
export const ARTIFACTS_DIR = "artifacts";

export function atlasDir(root: string): string {
  return path.join(root, ATLAS_DIR);
}

export function modelPath(root: string): string {
  return path.join(atlasDir(root), MODEL_FILE);
}

export function artifactsDir(root: string): string {
  return path.join(atlasDir(root), ARTIFACTS_DIR);
}

export function modelExists(root: string): boolean {
  return fs.existsSync(modelPath(root));
}

export function loadModel(root: string): AtlasModel {
  const p = modelPath(root);
  if (!fs.existsSync(p)) {
    throw new Error(
      `No Atlas model found at ${path.relative(root, p) || p}. Run \`atlas scan\` first to build one.`,
    );
  }
  const raw = fs.readFileSync(p, "utf8");
  const model = JSON.parse(raw) as AtlasModel;
  if (model.schemaVersion !== MODEL_SCHEMA_VERSION) {
    throw new Error(
      `Atlas model schema v${model.schemaVersion} is incompatible with this tool (v${MODEL_SCHEMA_VERSION}). Re-run \`atlas scan\`.`,
    );
  }
  // The persisted root is intentionally blank (portable, machine-independent).
  // Rehydrate it from the path we're actually operating on.
  model.repo.root = path.resolve(root);
  return model;
}

export interface SaveOptions {
  /** Snapshot the previous model into history/ before overwriting. */
  snapshot?: boolean;
  /** Short label for the snapshot file (e.g. a git short-sha). */
  label?: string;
}

/**
 * Persist the model to `.atlas/model.json`. The model is intentionally stored as
 * pretty-printed, key-sorted JSON so it is itself diffable in version control.
 */
export function saveModel(root: string, model: AtlasModel, opts: SaveOptions = {}): void {
  const dir = atlasDir(root);
  fs.mkdirSync(dir, { recursive: true });

  if (opts.snapshot && fs.existsSync(modelPath(root))) {
    const histDir = path.join(dir, HISTORY_DIR);
    fs.mkdirSync(histDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const label = opts.label ? `-${sanitize(opts.label)}` : "";
    fs.copyFileSync(modelPath(root), path.join(histDir, `${stamp}${label}.json`));
  }

  model.updatedAt = new Date().toISOString();
  recomputeStats(model);
  // Persist with a blank root so the committed file is machine-independent;
  // loadModel() rehydrates the real root. In-memory `model` keeps its abs root.
  const portable: AtlasModel = { ...model, repo: { ...model.repo, root: "" } };
  fs.writeFileSync(modelPath(root), stableStringify(portable) + "\n", "utf8");
}

function sanitize(s: string): string {
  return s.replace(/[^a-z0-9._-]/gi, "_").slice(0, 40);
}

/** Deterministic JSON with sorted object keys — keeps the file diff-friendly. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(value, sortKeysReplacer(), 2);
}

function sortKeysReplacer() {
  return function (this: unknown, _key: string, val: unknown) {
    if (val && typeof val === "object" && !Array.isArray(val)) {
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(val as Record<string, unknown>).sort()) {
        sorted[k] = (val as Record<string, unknown>)[k];
      }
      return sorted;
    }
    return val;
  };
}
