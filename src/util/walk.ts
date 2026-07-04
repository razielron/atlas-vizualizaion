import fs from "node:fs";
import path from "node:path";
import { isSupportedSource, toRel } from "./paths.js";

/** Directories we never descend into during a scan. */
const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "out",
  ".next",
  ".nuxt",
  "coverage",
  ".atlas",
  "__pycache__",
  ".venv",
  "venv",
  ".mypy_cache",
  ".pytest_cache",
  "vendor",
  ".turbo",
  ".cache",
]);

/** Files that are supported source but are noise for a structural map. */
function isNoise(rel: string): boolean {
  return (
    rel.endsWith(".d.ts") ||
    rel.endsWith(".min.js") ||
    /(^|\/)[^/]*\.(test|spec)\.[jt]sx?$/.test(rel)
  );
}

export interface WalkOptions {
  includeTests?: boolean;
  maxFiles?: number;
}

/** Recursively collect supported source files under `root`. */
export function walkSource(root: string, opts: WalkOptions = {}): string[] {
  const out: string[] = [];
  const max = opts.maxFiles ?? 20000;

  const visit = (dir: string): void => {
    if (out.length >= max) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= max) return;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith(".atlas")) continue;
        visit(full);
      } else if (entry.isFile()) {
        const rel = toRel(root, full);
        if (!isSupportedSource(rel)) continue;
        if (!opts.includeTests && isNoise(rel)) continue;
        out.push(rel);
      }
    }
  };

  visit(root);
  out.sort();
  return out;
}
