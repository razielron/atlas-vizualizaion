/**
 * Reconstruct the "before" model for a change.
 *
 * The "after" model is the freshly-scanned working tree. To diff designs we also
 * need the model as it was at the base revision. We build it from a ScanSource
 * that returns base-revision blob content for the changed files and disk content
 * for everything else — so unchanged files map identically in both models and
 * never produce spurious diffs.
 */
import fs from "node:fs";
import path from "node:path";
import type { ChangeSet } from "../model/change.js";
import type { AtlasModel } from "../model/types.js";
import { buildModelFromSource, type ScanResult, type ScanSource } from "../scan/build.js";
import { isSupportedSource } from "../util/paths.js";
import { fileAtRevision } from "../diff/git.js";
import { attachDesigns } from "./scan.js";

export function buildBeforeModel(
  root: string,
  base: string,
  afterModel: AtlasModel,
  changeset: ChangeSet,
): ScanResult {
  const abs = path.resolve(root);
  const beforeFiles = new Set(Object.keys(afterModel.files));
  const overrides = new Map<string, string | null>();

  for (const change of changeset.files) {
    switch (change.status) {
      case "added":
        beforeFiles.delete(change.path);
        break;
      case "deleted":
        beforeFiles.add(change.path);
        overrides.set(change.path, fileAtRevision(root, base, change.path));
        break;
      case "renamed": {
        beforeFiles.delete(change.path);
        const op = change.oldPath ?? change.path;
        beforeFiles.add(op);
        overrides.set(op, fileAtRevision(root, base, op));
        break;
      }
      default: // modified
        overrides.set(change.path, fileAtRevision(root, base, change.path));
    }
  }

  const source: ScanSource = {
    root: abs,
    name: afterModel.repo.name,
    files: [...beforeFiles].filter(isSupportedSource).sort(),
    read(rel: string): string | null {
      if (overrides.has(rel)) return overrides.get(rel) ?? null;
      try {
        return fs.readFileSync(path.join(abs, rel), "utf8");
      } catch {
        return null;
      }
    },
  };

  const result = buildModelFromSource(source);
  attachDesigns(result.model, result.facts);
  result.model.revision = base;
  return result;
}
