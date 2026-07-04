import { createHash } from "node:crypto";
import path from "node:path";

/** Normalize any path to repo-relative, forward-slashed form. */
export function toRel(root: string, abs: string): string {
  return path.relative(root, abs).split(path.sep).join("/");
}

/** Resolve a repo-relative, forward-slashed path back to absolute. */
export function toAbs(root: string, rel: string): string {
  return path.resolve(root, rel);
}

export function sha1(content: string): string {
  return createHash("sha1").update(content).digest("hex").slice(0, 12);
}

const LANG_BY_EXT: Record<string, string> = {
  ".ts": "ts",
  ".tsx": "tsx",
  ".js": "js",
  ".jsx": "jsx",
  ".mjs": "js",
  ".cjs": "js",
  ".py": "py",
};

export function langOf(file: string): "ts" | "tsx" | "js" | "jsx" | "py" | null {
  const ext = path.extname(file).toLowerCase();
  const lang = LANG_BY_EXT[ext];
  return (lang as "ts" | "tsx" | "js" | "jsx" | "py") ?? null;
}

export function isSupportedSource(file: string): boolean {
  return langOf(file) !== null;
}
