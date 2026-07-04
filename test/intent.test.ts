import { describe, expect, test } from "vitest";
import { compileGlob, extractKeywords, makeIntentMatcher } from "../src/diff/intent.js";
import { redact, containsSecret } from "../src/render/redact.js";

describe("intent matching", () => {
  test("path globs scope requested changes", () => {
    const m = makeIntentMatcher({ paths: ["src/auth/**", "src/api/*.ts"] });
    expect(m.provided).toBe(true);
    expect(m.matches("src/auth/login.ts")).toBe(true);
    expect(m.matches("src/auth/deep/nested/file.ts")).toBe(true);
    expect(m.matches("src/api/routes.ts")).toBe(true);
    expect(m.matches("src/store/todo.ts")).toBe(false);
  });

  test("keywords from a description match file paths", () => {
    const m = makeIntentMatcher({ description: "add archive support to the todo store" });
    expect(m.matches("src/store/todoStore.ts")).toBe(true); // "store" keyword
    expect(m.matches("src/factory/shape.ts")).toBe(false);
  });

  test("no spec means everything is in scope", () => {
    const m = makeIntentMatcher();
    expect(m.provided).toBe(false);
    expect(m.matches("anything.ts")).toBe(true);
  });

  test("glob compilation", () => {
    expect(compileGlob("src/**/*.ts").test("src/a/b/c.ts")).toBe(true);
    expect(compileGlob("*.ts").test("a/b.ts")).toBe(false);
    expect(extractKeywords("Add a NEW Feature")).toEqual(["feature"]);
  });
});

describe("secret redaction", () => {
  test("redacts common secret shapes and never leaks them", () => {
    const samples = [
      "const k = 'sk-ABCDEF0123456789ABCDEF';",
      "token: ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
      "password = 'hunter2secret'",
    ];
    for (const s of samples) {
      expect(containsSecret(s)).toBe(true);
      const r = redact(s);
      expect(r).toContain("redacted");
      expect(r).not.toContain("hunter2secret");
      expect(r).not.toContain("ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789");
    }
  });

  test("leaves ordinary text untouched", () => {
    expect(redact("added action addTodo to the store")).toBe("added action addTodo to the store");
  });
});
