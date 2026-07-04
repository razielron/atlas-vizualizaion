#!/usr/bin/env node
/**
 * Atlas CLI — `atlas scan | recap | view`.
 *
 * scan   cold-start / rebuild the persistent model in .atlas/
 * recap  render a change as a layered visual diff on the model
 * view   render the whole model as a browsable artifact
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { collectDiff, currentRevision, isGitRepo, WORKTREE } from "./diff/git.js";
import type { IntentSpec } from "./diff/intent.js";
import { recomputeStats } from "./model/types.js";
import { artifactsDir, loadModel, modelExists, saveModel } from "./model/store.js";
import { buildBeforeModel } from "./pipeline/before.js";
import { buildRecap } from "./pipeline/recap.js";
import { scanRepo } from "./pipeline/scan.js";
import { renderModelArtifact, renderRecapArtifact } from "./render/artifact.js";

const ATLAS_VERSION = "0.1.0";

interface Args {
  _: string[];
  flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): Args {
  const _: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq !== -1) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const key = a.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      _.push(a);
    }
  }
  return { _, flags };
}

const C = {
  dim: (s: string) => `\x1b[2m${s}\x1b[0m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  red: (s: string) => `\x1b[31m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
  cyan: (s: string) => `\x1b[36m${s}\x1b[0m`,
  purple: (s: string) => `\x1b[35m${s}\x1b[0m`,
};

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

/**
 * Best-effort: hand the artifact to the OS default handler. Fully detached and
 * non-fatal — if the launch fails (headless box, no default browser, sandbox),
 * we never hang or crash; the caller has already printed a clickable file:// URL.
 */
function openInBrowser(file: string): boolean {
  try {
    let cmd: string;
    let args: string[];
    if (process.platform === "win32") {
      cmd = "cmd";
      // `start "" <file>` — empty title arg, then the path.
      args = ["/c", "start", "", file];
    } else if (process.platform === "darwin") {
      cmd = "open";
      args = [file];
    } else {
      cmd = "xdg-open";
      args = [file];
    }
    const child = spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true });
    child.on("error", () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

// ---- commands --------------------------------------------------------------

function cmdScan(root: string, args: Args): void {
  const includeTests = !!args.flags["include-tests"];
  const maxFiles = args.flags["max-files"] ? Number(args.flags["max-files"]) : undefined;
  process.stdout.write(C.dim(`Scanning ${root} …\n`));
  const t0 = Date.now();
  const { model } = scanRepo(root, { includeTests, maxFiles });
  model.revision = isGitRepo(root) ? currentRevision(root) : null;
  recomputeStats(model);
  saveModel(root, model, { snapshot: modelExists(root), label: model.revision ?? "scan" });
  const ms = Date.now() - t0;

  const designByType = tally(model.designs.map((d) => d.type));
  console.log(
    `\n${C.bold("Atlas model built")} ${C.dim(`(${ms}ms)`)}\n` +
      `  ${C.cyan(String(model.stats.files))} files · ${C.cyan(String(model.stats.nodes))} nodes · ${C.cyan(String(model.stats.edges))} edges\n` +
      `  ${C.cyan(String(model.stats.designs))} designs: ${formatTally(designByType) || C.dim("none")}\n` +
      `  saved to ${C.bold(".atlas/model.json")}${model.revision ? C.dim(` @ ${model.revision}`) : ""}`,
  );
}

async function cmdRecap(root: string, args: Args): Promise<void> {
  if (!isGitRepo(root)) {
    console.error(C.red("Not a git repository.") + " `atlas recap` needs git to collect a diff. Run `git init` and commit a baseline first.");
    process.exitCode = 1;
    return;
  }

  const base = (args.flags.base as string) ?? "HEAD";
  const head = (args.flags.head as string) ?? WORKTREE;
  const editor = (args.flags.editor as string) ?? "vscode";
  const force = !!args.flags.force;

  const intent: IntentSpec = {};
  if (typeof args.flags.intent === "string") intent.description = args.flags.intent;
  if (typeof args.flags.paths === "string") intent.paths = (args.flags.paths as string).split(",").map((s) => s.trim());

  const persisted = modelExists(root) ? loadModel(root) : null;

  process.stdout.write(C.dim("Scanning working tree …\n"));
  const { model: afterModel } = scanRepo(root);
  afterModel.revision = currentRevision(root);

  const changeset = collectDiff(root, { base, head });
  if (!changeset.files.length) {
    console.log(C.dim(`No source changes between ${base} and ${head}. Nothing to recap.`));
    // Still refresh the persisted model.
    saveModel(root, afterModel, { snapshot: modelExists(root), label: afterModel.revision ?? "recap" });
    return;
  }

  process.stdout.write(C.dim(`Reconstructing ${base} model …\n`));
  const before = buildBeforeModel(root, base, afterModel, changeset).model;

  const { recap, renderModel } = buildRecap(afterModel, before, changeset, { intent, persistedModel: persisted });

  // Persist the refreshed model (snapshot the previous).
  saveModel(root, afterModel, { snapshot: modelExists(root), label: afterModel.revision ?? "recap" });

  printRecapSummary(recap, changeset);

  if (args.flags.json) {
    console.log("\n" + JSON.stringify(recap, null, 2));
  }

  if (!recap.proportional && !force) {
    console.log(
      `\n${C.dim("○")} ${C.bold("Atlas stayed quiet.")} ${recap.proportionalReason}\n` +
        `  ${C.dim("Pass --force to render an artifact anyway.")}`,
    );
    return;
  }

  const html = renderRecapArtifact(recap, renderModel, { editor, force });
  const outDir = artifactsDir(root);
  ensureDir(outDir);
  const out = (args.flags.out as string) ?? path.join(outDir, `recap-${stamp()}.html`);
  fs.writeFileSync(out, html, "utf8");
  reportArtifact(root, out, !!args.flags.open);
}

function cmdView(root: string, args: Args): void {
  const editor = (args.flags.editor as string) ?? "vscode";
  let model;
  if (args.flags.scan || !modelExists(root)) {
    process.stdout.write(C.dim("Scanning …\n"));
    model = scanRepo(root).model;
    model.revision = isGitRepo(root) ? currentRevision(root) : null;
    saveModel(root, model, { snapshot: modelExists(root), label: model.revision ?? "view" });
  } else {
    model = loadModel(root);
  }
  const html = renderModelArtifact(model, { editor });
  const outDir = artifactsDir(root);
  ensureDir(outDir);
  const out = (args.flags.out as string) ?? path.join(outDir, `model.html`);
  fs.writeFileSync(out, html, "utf8");
  reportArtifact(root, out, !!args.flags.open);
}

/** Print the artifact path + a clickable file:// URL, and optionally open it. */
function reportArtifact(root: string, out: string, open: boolean): void {
  const abs = path.resolve(out);
  const rel = path.relative(root, abs) || abs;
  const url = pathToFileURL(abs).href;
  console.log(`\n${C.green("✓")} Artifact written to ${C.bold(rel)}`);
  console.log(`  open: ${C.cyan(url)}`);
  if (open) {
    const launched = openInBrowser(abs);
    if (!launched) console.log(C.dim("  (could not launch a browser automatically — open the link above)"));
  }
}

// ---- output helpers --------------------------------------------------------

function printRecapSummary(recap: ReturnType<typeof buildRecap>["recap"], changeset: ReturnType<typeof collectDiff>): void {
  const altColor: Record<string, (s: string) => string> = {
    system: C.red,
    design: C.yellow,
    flow: C.cyan,
    code: C.green,
    none: C.dim,
  };
  const paint = altColor[recap.altitude] ?? C.dim;
  console.log(
    `\n${C.bold("Recap")} ${paint(`[${recap.altitude}]`)} ${C.dim(`${changeset.base} → ${changeset.head}`)}`,
  );
  const c = tallyFlags(recap);
  console.log(
    `  ${C.green(`+${c.added}`)} ${C.red(`-${c.removed}`)} ${C.yellow(`~${c.modified}`)} ${C.purple(`◎${c.blast} blast`)}` +
      `  ·  ${changeset.files.length} file(s)`,
  );
  if (recap.intent.provided) {
    console.log(
      `  intent: ${C.green(String(recap.intent.requested.length))} requested · ` +
        `${C.yellow(String(recap.intent.sideEffects.length))} side-effect · ` +
        `${C.purple(String(recap.intent.blast.length))} blast`,
    );
    if (recap.intent.sideEffects.length) {
      console.log(`  ${C.yellow("⚠")} ${recap.intent.sideEffects.length} change(s) outside the requested scope — review these first.`);
    }
  }
  if (recap.narrative.length) {
    console.log(C.dim("\n  Narrative:"));
    for (const s of recap.narrative.slice(0, 8)) {
      console.log(`    ${s.order}. ${s.text.replace(/`/g, "")}${s.inferred ? C.dim(" (inferred)") : ""}`);
    }
  }
  if (recap.driftedFiles.length) {
    console.log(C.yellow(`\n  ⚠ ${recap.driftedFiles.length} file(s) drifted since last scan — run \`atlas scan\` to reconcile.`));
  }
}

function tallyFlags(recap: ReturnType<typeof buildRecap>["recap"]): Record<string, number> {
  const c = { added: 0, removed: 0, modified: 0, blast: 0 };
  for (const n of recap.nodeChanges) c[n.flag]++;
  return c;
}

function tally(items: string[]): Record<string, number> {
  const c: Record<string, number> = {};
  for (const it of items) c[it] = (c[it] ?? 0) + 1;
  return c;
}

function formatTally(t: Record<string, number>): string {
  return Object.entries(t)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k} ${C.bold(String(v))}`)
    .join(", ");
}

function help(): void {
  console.log(`${C.bold("Atlas")} ${C.dim("v" + ATLAS_VERSION)} — a living visual map of your codebase

${C.bold("Usage")}
  atlas scan [path]                 Build/refresh the persistent model in .atlas/
  atlas recap [path] [options]      Render a change as a layered visual diff
  atlas view  [path] [options]      Render the whole model as an artifact

${C.bold("scan options")}
  --include-tests                   Include *.test/*.spec files
  --max-files <n>                   Cap files scanned (large-repo guard)

${C.bold("recap options")}
  --base <ref>                      Base revision (default: HEAD)
  --head <ref|WORKTREE>             Head revision (default: WORKTREE = uncommitted)
  --intent "<text>"                 What you asked for — enables the intent split
  --paths <glob,glob>               Scope globs for the request (e.g. "src/auth/**")
  --editor <vscode|none|prefix>     Click-to-code scheme (default: vscode)
  --force                           Emit an artifact even for small changes
  --json                            Also print the recap as JSON
  --open                            Open the artifact in your browser
  --out <file>                      Output path for the artifact

${C.bold("view options")}
  --scan                            Rescan before rendering
  --editor, --out, --open           As above

${C.dim("The model lives in .atlas/ — versioned with your code, diffable, no server.")}`);
}

// ---- entry -----------------------------------------------------------------

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.flags.version || args.flags.v) {
    console.log(ATLAS_VERSION);
    return;
  }
  const cmd = args._[0];
  if (!cmd || args.flags.help || args.flags.h || cmd === "help") {
    help();
    return;
  }
  const root = path.resolve(args._[1] ?? ".");
  if (!fs.existsSync(root)) {
    console.error(C.red(`Path not found: ${root}`));
    process.exitCode = 1;
    return;
  }

  try {
    switch (cmd) {
      case "scan":
        cmdScan(root, args);
        break;
      case "recap":
        await cmdRecap(root, args);
        break;
      case "view":
        cmdView(root, args);
        break;
      default:
        console.error(C.red(`Unknown command: ${cmd}`));
        help();
        process.exitCode = 1;
    }
  } catch (err) {
    console.error(C.red("Atlas error: ") + (err instanceof Error ? err.message : String(err)));
    process.exitCode = 1;
  }
}

void main();
