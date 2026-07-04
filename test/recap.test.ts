import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { collectDiff } from "../src/diff/git.js";
import { buildBeforeModel } from "../src/pipeline/before.js";
import { buildRecap } from "../src/pipeline/recap.js";
import { scanRepo } from "../src/pipeline/scan.js";

const tmpRoots: string[] = [];
afterAll(() => {
  for (const r of tmpRoots) fs.rmSync(r, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): void {
  execFileSync("git", args, { cwd: root, stdio: "ignore" });
}

function makeRepo(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-test-"));
  tmpRoots.push(root);
  writeAll(root, files);
  git(root, "init");
  git(root, "config", "user.email", "t@t.dev");
  git(root, "config", "user.name", "t");
  git(root, "add", "-A");
  git(root, "commit", "-m", "baseline");
  return root;
}

function writeAll(root: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
}

const BASE = {
  "src/store/todo.ts": `import { create } from "zustand";
export const useTodo = create((set) => ({
  todos: [],
  addTodo: (t) => set((s) => ({ todos: [...s.todos, t] })),
}));
`,
  "src/factory/shape.ts": `export function createShape(k) {
  if (k === "c") return new Circle();
  if (k === "s") return new Square();
  throw new Error("no");
}
`,
  "src/util/format.ts": `export function format(x) { return String(x); }
`,
  "src/index.ts": `import { useTodo } from "./store/todo";
export { useTodo };
`,
};

describe("recap pipeline (end to end, real git)", () => {
  test("splits requested vs side-effect and detects design changes", () => {
    const root = makeRepo(BASE);

    // Agent change: requested = add action to the store; side effect = new factory product + touch util.
    writeAll(root, {
      "src/store/todo.ts": `import { create } from "zustand";
export const useTodo = create((set) => ({
  todos: [],
  archived: [],
  addTodo: (t) => set((s) => ({ todos: [...s.todos, t] })),
  archiveTodo: (id) => set((s) => ({ archived: [...s.archived, id] })),
}));
`,
      "src/factory/shape.ts": `export function createShape(k) {
  if (k === "c") return new Circle();
  if (k === "s") return new Square();
  if (k === "t") return new Triangle();
  throw new Error("no");
}
`,
      "src/util/format.ts": `export function format(x) { return String(x).trim(); }
`,
    });

    const { model: afterModel } = scanRepo(root);
    const changeset = collectDiff(root, { base: "HEAD" });
    expect(changeset.files.length).toBe(3);

    const before = buildBeforeModel(root, "HEAD", afterModel, changeset).model;
    const { recap } = buildRecap(afterModel, before, changeset, {
      intent: { paths: ["src/store/**"] },
    });

    // Altitude: design-level (store/factory changed), proportional.
    expect(["design", "system"]).toContain(recap.altitude);
    expect(recap.proportional).toBe(true);

    // Store design gained archiveTodo + archived.
    const storeChange = recap.designChanges.find((d) => d.design.type === "store");
    expect(storeChange).toBeTruthy();
    expect(storeChange!.parts["actions:archiveTodo"]).toBe("added");
    expect(storeChange!.parts["state:archived"]).toBe("added");

    // Factory design gained a product.
    const factoryChange = recap.designChanges.find((d) => d.design.type === "factory");
    expect(factoryChange).toBeTruthy();
    expect(factoryChange!.parts["products:Triangle"]).toBe("added");

    // Intent split: store change is requested; factory + util are side effects.
    expect(recap.intent.provided).toBe(true);
    expect(recap.intent.sideEffects.length).toBeGreaterThan(0);
    const sideFiles = new Set(
      recap.intent.sideEffects.map((id) => afterModel.nodes[id]?.loc?.file).filter(Boolean),
    );
    expect([...sideFiles].some((f) => f?.includes("factory"))).toBe(true);
    expect([...sideFiles].some((f) => f?.includes("store"))).toBe(false);
  });

  test("stays quiet (not proportional) for a trivial one-line edit", () => {
    const root = makeRepo(BASE);
    writeAll(root, {
      "src/util/format.ts": `export function format(x) { return String(x).trimEnd(); }
`,
    });
    const { model: afterModel } = scanRepo(root);
    const changeset = collectDiff(root, { base: "HEAD" });
    const before = buildBeforeModel(root, "HEAD", afterModel, changeset).model;
    const { recap } = buildRecap(afterModel, before, changeset, {});

    expect(recap.altitude).toBe("code");
    expect(recap.proportional).toBe(false);
    expect(recap.proportionalReason).toMatch(/small|threshold/i);
  });

  test("flags a brand-new file as a system-level change", () => {
    const root = makeRepo(BASE);
    writeAll(root, {
      "src/payments/stripe.ts": `import Stripe from "stripe";
export function charge(amount) { return new Stripe().charge(amount); }
`,
    });
    const { model: afterModel } = scanRepo(root);
    const changeset = collectDiff(root, { base: "HEAD" });
    const before = buildBeforeModel(root, "HEAD", afterModel, changeset).model;
    const { recap } = buildRecap(afterModel, before, changeset, {});

    expect(recap.altitude).toBe("system");
    const added = recap.nodeChanges.filter((n) => n.flag === "added");
    expect(added.some((n) => n.nodeId === "mod:src/payments/stripe.ts")).toBe(true);
  });
});
