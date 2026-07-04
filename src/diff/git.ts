/**
 * Git access: revision resolution, blob content at a revision, and diff
 * collection + unified-diff parsing into a ChangeSet.
 *
 * All grounding starts here: the ChangeSet is the real diff, and file content at
 * the base revision is read straight from git blobs.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { ChangeSet, FileChange, Hunk } from "../model/change.js";
import { isSupportedSource } from "../util/paths.js";

export const WORKTREE = "WORKTREE";

function git(root: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });
}

function gitSafe(root: string, args: string[]): string | null {
  try {
    return git(root, args);
  } catch {
    return null;
  }
}

export function isGitRepo(root: string): boolean {
  return gitSafe(root, ["rev-parse", "--is-inside-work-tree"])?.trim() === "true";
}

export function currentRevision(root: string): string | null {
  return gitSafe(root, ["rev-parse", "--short", "HEAD"])?.trim() ?? null;
}

export function resolveRef(root: string, ref: string): string | null {
  return gitSafe(root, ["rev-parse", "--short", ref])?.trim() ?? null;
}

/** File content at a revision, or null if the file did not exist there. */
export function fileAtRevision(root: string, rev: string, path: string): string | null {
  return gitSafe(root, ["show", `${rev}:${path}`]);
}

export interface DiffSpec {
  /** Base ref. Defaults to HEAD (i.e. working-tree changes). */
  base?: string;
  /** Head ref, or WORKTREE for uncommitted changes. */
  head?: string;
}

/**
 * Collect a ChangeSet. Two modes:
 *  - head === WORKTREE (default): working-tree changes vs base (tracked + untracked).
 *  - explicit base..head: committed range.
 */
export function collectDiff(root: string, spec: DiffSpec = {}): ChangeSet {
  const base = spec.base ?? "HEAD";
  const head = spec.head ?? WORKTREE;

  const args =
    head === WORKTREE
      ? ["diff", "--no-color", "--no-ext-diff", "-U0", "-M", base]
      : ["diff", "--no-color", "--no-ext-diff", "-U0", "-M", base, head];

  const raw = gitSafe(root, args) ?? "";
  const files = parseUnifiedDiff(raw);

  if (head === WORKTREE) {
    // Untracked files never appear in `git diff`; surface them as additions.
    const untracked = gitSafe(root, ["ls-files", "--others", "--exclude-standard"]) ?? "";
    for (const p of untracked.split("\n").map((s) => s.trim()).filter(Boolean)) {
      if (!isSupportedSource(p)) continue;
      if (files.some((f) => f.path === p)) continue;
      files.push(untrackedAsAdded(root, p));
    }
  }

  return { base, head, files: files.filter((f) => isSupportedSource(f.path) || f.status === "deleted") };
}

function untrackedAsAdded(root: string, rel: string): FileChange {
  let text = "";
  try {
    text = fs.readFileSync(path.join(root, rel), "utf8");
  } catch {
    text = "";
  }
  const lineCount = text ? text.split("\n").length : 0;
  return {
    path: rel,
    status: "added",
    hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: lineCount }],
    addedLines: range(1, lineCount),
    removedLines: [],
  };
}

// ---- unified diff parsing --------------------------------------------------

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

export function parseUnifiedDiff(raw: string): FileChange[] {
  const lines = raw.split("\n");
  const files: FileChange[] = [];
  let cur: FileChange | null = null;
  let newLine = 0;
  let oldLine = 0;

  const flush = (): void => {
    if (cur) files.push(cur);
    cur = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.startsWith("diff --git ")) {
      flush();
      const m = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
      const path = m ? m[2] : "";
      cur = {
        path,
        status: "modified",
        hunks: [],
        addedLines: [],
        removedLines: [],
      };
      continue;
    }
    if (!cur) continue;

    if (line.startsWith("new file mode")) cur.status = "added";
    else if (line.startsWith("deleted file mode")) cur.status = "deleted";
    else if (line.startsWith("rename from ")) {
      cur.status = "renamed";
      cur.oldPath = line.slice("rename from ".length).trim();
    } else if (line.startsWith("rename to ")) {
      cur.path = line.slice("rename to ".length).trim();
    } else if (line.startsWith("Binary files")) {
      cur.suppressed = true;
    } else if (line.startsWith("--- ")) {
      const p = line.slice(4).trim();
      if (p !== "/dev/null" && p.startsWith("a/")) cur.oldPath ??= p.slice(2);
    } else if (line.startsWith("+++ ")) {
      const p = line.slice(4).trim();
      if (p !== "/dev/null" && p.startsWith("b/")) cur.path = p.slice(2);
    } else {
      const hm = HUNK_RE.exec(line);
      if (hm) {
        const hunk: Hunk = {
          oldStart: Number(hm[1]),
          oldLines: hm[2] === undefined ? 1 : Number(hm[2]),
          newStart: Number(hm[3]),
          newLines: hm[4] === undefined ? 1 : Number(hm[4]),
        };
        cur.hunks.push(hunk);
        oldLine = hunk.oldStart;
        newLine = hunk.newStart;
      } else if (line.startsWith("+") && !line.startsWith("+++")) {
        cur.addedLines.push(newLine);
        newLine++;
      } else if (line.startsWith("-") && !line.startsWith("---")) {
        cur.removedLines.push(oldLine);
        oldLine++;
      }
    }
  }
  flush();
  return files;
}

function range(a: number, b: number): number[] {
  const out: number[] = [];
  for (let i = a; i <= b; i++) out.push(i);
  return out;
}
