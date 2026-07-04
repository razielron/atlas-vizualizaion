import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { parseTsFile } from "../src/scan/ts.js";
import { buildBaseModel } from "../src/scan/build.js";
import { attachDesigns } from "../src/pipeline/scan.js";

describe("TypeScript extraction", () => {
  test("extracts exported symbols, imports and calls", () => {
    const src = `
import { create } from "zustand";
import { helper } from "./util";
export function run() { helper(); }
export const x = 1;
interface Hidden { a: string; }
export interface User { id: string; email: string; name: string; }
`;
    const f = parseTsFile("src/a.ts", src, "ts");
    const names = f.symbols.map((s) => s.name);
    expect(names).toContain("run");
    expect(names).toContain("x");
    expect(names).toContain("User");
    expect(f.imports.find((i) => i.source === "zustand")?.external).toBe(true);
    expect(f.imports.find((i) => i.source === "./util")?.external).toBe(false);
    expect(f.symbols.find((s) => s.name === "run")?.calls).toContain("helper");
    expect(f.symbols.find((s) => s.name === "User")?.fields).toEqual(["id", "email", "name"]);
  });

  test("detects a zustand store shape (top-level state only)", () => {
    const src = `
import { create } from "zustand";
export const useStore = create((set) => ({
  count: 0,
  items: [],
  inc: () => set((s) => ({ count: s.count + 1, temp: { nested: true } })),
  reset: () => set({ count: 0 }),
}));`;
    const f = parseTsFile("src/store.ts", src, "ts");
    const store = f.symbols.find((s) => s.name === "useStore")!;
    expect(store.signals).toContain("store-call:create");
    expect(store.fields.sort()).toEqual(["count", "items"]);
    expect(store.produces.sort()).toEqual(["inc", "reset"]);
    // nested `temp` must NOT leak into state
    expect(store.fields).not.toContain("temp");
    expect(store.fields).not.toContain("nested");
  });

  test("detects a factory constructing multiple products, ignoring built-ins", () => {
    const src = `
export function createShape(kind: string): Shape {
  if (kind === "c") return new Circle();
  if (kind === "s") return new Square();
  throw new Error("bad");
}`;
    const f = parseTsFile("src/factory.ts", src, "ts");
    const fac = f.symbols.find((s) => s.name === "createShape")!;
    expect(fac.signals).toContain("factory-name");
    expect(fac.signals).toContain("constructs-multiple");
    expect(fac.produces).toContain("Circle");
    expect(fac.produces).toContain("Square");
  });

  test("detects express routes and event emits", () => {
    const src = `
import express from "express";
const router = express.Router();
router.get("/todos", handler);
router.post("/todos", handler);
bus.emit("todo:created", x);
bus.on("todo:created", h);`;
    const f = parseTsFile("src/api.ts", src, "ts");
    expect(f.routes.map((r) => r.method + " " + r.routePath).sort()).toEqual([
      "GET /todos",
      "POST /todos",
    ]);
    expect(f.events.find((e) => e.direction === "produce")?.name).toBe("todo:created");
    expect(f.events.find((e) => e.direction === "consume")?.name).toBe("todo:created");
  });
});

describe("model build + design detection over the example app", () => {
  test("builds a grounded model and detects the expected designs", () => {
    const root = fileURLToPath(new URL("../examples/todo-app", import.meta.url));
    const { model, facts } = buildBaseModel(root);
    attachDesigns(model, facts);

    expect(model.stats.files).toBeGreaterThanOrEqual(6);
    const types = model.designs.map((d) => d.type);
    expect(types).toContain("store");
    expect(types).toContain("factory");
    expect(types).toContain("api-surface");
    expect(types).toContain("data-model");

    const store = model.designs.find((d) => d.type === "store")!;
    expect(store.title).toBe("useTodoStore");
    expect(store.data.actions).toContain("addTodo");
    expect(store.data.state).toContain("todos");
    // subscribers = modules importing the store
    expect((store.data.subscribers as string[]).length).toBeGreaterThan(0);

    const factory = model.designs.find((d) => d.type === "factory")!;
    expect(factory.data.products).toContain("Circle");
    expect(factory.data.products).not.toContain("Error");
  });
});
