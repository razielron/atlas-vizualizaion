/**
 * TypeScript / JavaScript fact extraction via the TypeScript compiler API.
 *
 * We parse each file into a real AST (no regex guessing) and extract only what
 * is genuinely present in source. This is the "true by construction" guarantee:
 * nodes, edges, routes, and events all trace back to concrete syntax.
 */
import ts from "typescript";
import type { Lang } from "../model/types.js";
import {
  emptyFileFacts,
  type EventFact,
  type FileFacts,
  type RouteFact,
  type SymbolFact,
} from "./facts.js";

const HTTP_METHODS = new Set(["get", "post", "put", "delete", "patch", "options", "head", "all"]);
const EVENT_PRODUCE = new Set(["emit", "publish", "dispatch", "send", "produce"]);
const EVENT_CONSUME = new Set(["on", "subscribe", "addEventListener", "consume", "addListener"]);

/** State-management libraries whose factory calls mark a store. */
const STORE_CALLS = new Set([
  "create", // zustand
  "createStore", // redux / effector / jotai-ish
  "configureStore", // redux toolkit
  "createSlice", // redux toolkit
  "defineStore", // pinia
  "writable", // svelte
  "readable", // svelte
  "atom", // jotai / recoil
  "reactive", // vue
  "observable", // mobx
  "signal", // solid / preact signals
]);

const FACTORY_NAME = /^(create|make|build|new|from|of)[A-Z_]|Factory$/;

function scriptKindOf(lang: Lang): ts.ScriptKind {
  switch (lang) {
    case "tsx":
      return ts.ScriptKind.TSX;
    case "ts":
      return ts.ScriptKind.TS;
    case "jsx":
      return ts.ScriptKind.JSX;
    case "js":
      return ts.ScriptKind.JS;
    default:
      return ts.ScriptKind.TS;
  }
}

export function parseTsFile(relPath: string, text: string, lang: Lang): FileFacts {
  const sf = ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true, scriptKindOf(lang));
  const loc = text.length ? text.split("\n").length : 0;
  const facts = emptyFileFacts(relPath, lang, loc);

  const lineOf = (pos: number): number => sf.getLineAndCharacterOfPosition(pos).line + 1;

  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt)) {
      collectImport(stmt, lineOf, facts);
      continue;
    }
    if (ts.isExportDeclaration(stmt) && stmt.moduleSpecifier) {
      // re-export: `export ... from "x"`
      if (ts.isStringLiteral(stmt.moduleSpecifier)) {
        const source = stmt.moduleSpecifier.text;
        facts.imports.push({
          source,
          names: ["*"],
          line: lineOf(stmt.getStart(sf)),
          external: isExternal(source),
        });
      }
      continue;
    }
    collectDeclaration(stmt, sf, lineOf, facts);
    // Route/event calls can appear at top level (e.g. app.get(...)).
    collectSideEffectCalls(stmt, sf, lineOf, facts, undefined);
  }

  return facts;
}

function collectImport(
  node: ts.ImportDeclaration,
  lineOf: (pos: number) => number,
  facts: FileFacts,
): void {
  if (!ts.isStringLiteral(node.moduleSpecifier)) return;
  const source = node.moduleSpecifier.text;
  const names: string[] = [];
  const clause = node.importClause;
  if (clause) {
    if (clause.name) names.push("default");
    const b = clause.namedBindings;
    if (b) {
      if (ts.isNamespaceImport(b)) names.push("*");
      else for (const el of b.elements) names.push(el.name.text);
    }
  }
  facts.imports.push({
    source,
    names: names.length ? names : ["*"],
    line: lineOf(node.getStart()),
    external: isExternal(source),
  });
}

function isExternal(source: string): boolean {
  return !source.startsWith(".") && !source.startsWith("/") && !source.startsWith("#");
}

function collectDeclaration(
  stmt: ts.Statement,
  sf: ts.SourceFile,
  lineOf: (pos: number) => number,
  facts: FileFacts,
): void {
  const exported = hasExport(stmt);

  if (ts.isFunctionDeclaration(stmt) && stmt.name) {
    facts.symbols.push(buildSymbol(stmt.name.text, "function", exported, stmt, sf, lineOf));
  } else if (ts.isClassDeclaration(stmt) && stmt.name) {
    const sym = buildSymbol(stmt.name.text, "class", exported, stmt, sf, lineOf);
    sym.bases = heritageNames(stmt);
    if (sym.bases.length) sym.signals.push(`extends:${sym.bases.join(",")}`);
    collectClassMembers(stmt, sf, lineOf, sym, facts);
    facts.symbols.push(sym);
  } else if (ts.isInterfaceDeclaration(stmt)) {
    const sym = buildSymbol(stmt.name.text, "interface", exported, stmt, sf, lineOf);
    sym.fields = stmt.members
      .map((m) => (m.name && ts.isIdentifier(m.name) ? m.name.text : ""))
      .filter(Boolean);
    facts.symbols.push(sym);
  } else if (ts.isTypeAliasDeclaration(stmt)) {
    const sym = buildSymbol(stmt.name.text, "type", exported, stmt, sf, lineOf);
    if (ts.isTypeLiteralNode(stmt.type)) {
      sym.fields = stmt.type.members
        .map((m) => (m.name && ts.isIdentifier(m.name) ? m.name.text : ""))
        .filter(Boolean);
    }
    facts.symbols.push(sym);
  } else if (ts.isEnumDeclaration(stmt)) {
    facts.symbols.push(buildSymbol(stmt.name.text, "enum", exported, stmt, sf, lineOf));
  } else if (ts.isVariableStatement(stmt)) {
    for (const decl of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name)) continue;
      const sym = buildSymbol(decl.name.text, "variable", exported, decl, sf, lineOf);
      if (decl.initializer) analyzeInitializer(decl.initializer, sf, sym);
      facts.symbols.push(sym);
    }
  }
}

function buildSymbol(
  name: string,
  kind: SymbolFact["kind"],
  exported: boolean,
  node: ts.Node,
  sf: ts.SourceFile,
  lineOf: (pos: number) => number,
): SymbolFact {
  const sym: SymbolFact = {
    name,
    kind,
    exported,
    startLine: lineOf(node.getStart(sf)),
    endLine: lineOf(node.getEnd()),
    calls: [],
    decorators: decoratorTexts(node),
    signals: [],
    fields: [],
    produces: [],
    bases: [],
  };
  // Body-level facts: called identifiers + constructed types.
  const { calls, news } = collectBodyRefs(node, sf);
  sym.calls = calls;
  if (news.length) sym.produces.push(...unique(news));

  // Factory heuristics: naming + constructs multiple distinct types.
  if (FACTORY_NAME.test(name)) sym.signals.push("factory-name");
  if (unique(news).length >= 2) sym.signals.push("constructs-multiple");

  for (const d of sym.decorators) sym.signals.push(`decorator:${d}`);
  return sym;
}

function analyzeInitializer(init: ts.Expression, sf: ts.SourceFile, sym: SymbolFact): void {
  // Unwrap `X as T` / parenthesized.
  let expr = init;
  while (ts.isAsExpression(expr) || ts.isParenthesizedExpression(expr)) expr = expr.expression;

  if (ts.isCallExpression(expr)) {
    const callee = calleeName(expr.expression);
    if (callee && STORE_CALLS.has(callee)) {
      sym.signals.push(`store-call:${callee}`);
      extractStoreShape(expr, sf, sym);
    }
    // arrow/function returning JSX or object -> still a variable; nothing else needed.
  }
  if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) {
    const { calls, news } = collectBodyRefs(expr, sf);
    sym.calls.push(...calls);
    if (news.length) sym.produces.push(...unique(news));
    if (unique(news).length >= 2) sym.signals.push("constructs-multiple");
  }
}

/**
 * Best-effort extraction of a store's state fields and actions from a call like
 * `create((set) => ({ count: 0, inc: () => ... }))` or
 * `createSlice({ initialState: {...}, reducers: {...} })`.
 * data-valued keys -> fields (state); function-valued keys -> produces (actions).
 *
 * Only the *top-level* state object is read (never object literals nested inside
 * action bodies), so a `set({ id, text })` inside an action doesn't leak into the
 * state shape.
 */
function extractStoreShape(call: ts.CallExpression, sf: ts.SourceFile, sym: SymbolFact): void {
  const objs: ts.ObjectLiteralExpression[] = [];
  for (const arg of call.arguments) {
    const top = topStateObject(arg);
    if (top) objs.push(top);
  }

  for (const obj of objs) {
    for (const prop of obj.properties) {
      if (!prop.name || !ts.isIdentifier(prop.name)) continue;
      const key = prop.name.text;
      if (key === "initialState" || key === "state") {
        // nested state object: its keys are fields
        const value =
          ts.isPropertyAssignment(prop) && prop.initializer ? prop.initializer : undefined;
        if (value && ts.isObjectLiteralExpression(value)) {
          for (const f of value.properties)
            if (f.name && ts.isIdentifier(f.name)) sym.fields.push(f.name.text);
        }
        continue;
      }
      if (key === "reducers" || key === "actions" || key === "getters") {
        const value =
          ts.isPropertyAssignment(prop) && prop.initializer ? prop.initializer : undefined;
        if (value && ts.isObjectLiteralExpression(value)) {
          for (const a of value.properties)
            if (a.name && ts.isIdentifier(a.name)) sym.produces.push(a.name.text);
        }
        continue;
      }
      const isFn =
        ts.isMethodDeclaration(prop) ||
        (ts.isPropertyAssignment(prop) &&
          (ts.isArrowFunction(prop.initializer) || ts.isFunctionExpression(prop.initializer)));
      if (isFn) sym.produces.push(key);
      else sym.fields.push(key);
    }
  }
  sym.fields = unique(sym.fields);
  sym.produces = unique(sym.produces);
  void sf;
}

/** Resolve the top-level state object of a store factory argument. */
function topStateObject(node: ts.Expression): ts.ObjectLiteralExpression | null {
  let n: ts.Expression = node;
  while (ts.isParenthesizedExpression(n) || ts.isAsExpression(n)) n = n.expression;
  if (ts.isObjectLiteralExpression(n)) return n;
  if (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) {
    const body = n.body;
    if (!body) return null;
    if (ts.isBlock(body)) {
      for (const st of body.statements) {
        if (ts.isReturnStatement(st) && st.expression) {
          let e: ts.Expression = st.expression;
          while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) e = e.expression;
          if (ts.isObjectLiteralExpression(e)) return e;
        }
      }
      return null;
    }
    let e: ts.Expression = body;
    while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) e = e.expression;
    if (ts.isObjectLiteralExpression(e)) return e;
  }
  return null;
}

function collectClassMembers(
  cls: ts.ClassDeclaration,
  sf: ts.SourceFile,
  _lineOf: (pos: number) => number,
  sym: SymbolFact,
  _facts: FileFacts,
): void {
  for (const member of cls.members) {
    if (ts.isPropertyDeclaration(member) && member.name && ts.isIdentifier(member.name)) {
      sym.fields.push(member.name.text);
    } else if (ts.isMethodDeclaration(member) && member.name && ts.isIdentifier(member.name)) {
      sym.produces.push(member.name.text);
      const decs = decoratorTexts(member);
      for (const d of decs) sym.signals.push(`method-decorator:${d}`);
    }
    // static getInstance / private constructor -> singleton signal
    if (
      ts.isMethodDeclaration(member) &&
      member.name &&
      ts.isIdentifier(member.name) &&
      member.name.text === "getInstance"
    ) {
      sym.signals.push("singleton:getInstance");
    }
  }
  sym.fields = unique(sym.fields);
  sym.produces = unique(sym.produces);
  void sf;
}

/** Collect called identifier names and `new X` constructor names inside a node. */
function collectBodyRefs(node: ts.Node, sf: ts.SourceFile): { calls: string[]; news: string[] } {
  const calls: string[] = [];
  const news: string[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n)) {
      const name = calleeName(n.expression);
      if (name) calls.push(name);
    } else if (ts.isNewExpression(n)) {
      const name = calleeName(n.expression);
      if (name) news.push(name);
    }
    n.forEachChild(visit);
  };
  node.forEachChild(visit);
  void sf;
  return { calls: unique(calls), news };
}

/** Detect `app.get("/x", handler)` route calls and `.emit("e")` event calls. */
function collectSideEffectCalls(
  node: ts.Node,
  sf: ts.SourceFile,
  lineOf: (pos: number) => number,
  facts: FileFacts,
  _scope: string | undefined,
): void {
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const method = n.expression.name.text;
      const objText = n.expression.expression.getText(sf);
      const firstArg = n.arguments[0];

      if (HTTP_METHODS.has(method) && firstArg && ts.isStringLiteral(firstArg)) {
        const handlerArg = n.arguments[n.arguments.length - 1];
        const route: RouteFact = {
          method: method.toUpperCase(),
          routePath: firstArg.text,
          line: lineOf(n.getStart(sf)),
          framework: routeFramework(objText),
        };
        if (handlerArg && ts.isIdentifier(handlerArg)) route.handler = handlerArg.text;
        facts.routes.push(route);
      }

      if (EVENT_PRODUCE.has(method) && firstArg && ts.isStringLiteral(firstArg)) {
        facts.events.push(eventFact("produce", method, firstArg.text, lineOf(n.getStart(sf))));
      }
      if (EVENT_CONSUME.has(method) && firstArg && ts.isStringLiteral(firstArg)) {
        facts.events.push(eventFact("consume", method, firstArg.text, lineOf(n.getStart(sf))));
      }
    }
    n.forEachChild(visit);
  };
  visit(node);
}

function routeFramework(objText: string): string {
  const t = objText.toLowerCase();
  if (t.includes("router")) return "router";
  if (t.includes("app")) return "express";
  if (t.includes("fastify")) return "fastify";
  return "http";
}

function eventFact(
  direction: "produce" | "consume",
  api: string,
  name: string,
  line: number,
): EventFact {
  return { direction, name, line, api };
}

// ---- small AST helpers -----------------------------------------------------

function hasExport(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  const mods = ts.getModifiers(node);
  return !!mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
}

function heritageNames(cls: ts.ClassDeclaration): string[] {
  const out: string[] = [];
  for (const h of cls.heritageClauses ?? []) {
    for (const t of h.types) {
      const name = calleeName(t.expression);
      if (name) out.push(name);
    }
  }
  return out;
}

function decoratorTexts(node: ts.Node): string[] {
  const decs = ts.canHaveDecorators(node) ? ts.getDecorators(node) : undefined;
  if (!decs) return [];
  return decs.map((d) => {
    const expr = ts.isCallExpression(d.expression) ? d.expression.expression : d.expression;
    return calleeName(expr) ?? "decorator";
  });
}

/** Resolve the "name" of a callee expression: `a.b.c` -> "c", `foo` -> "foo". */
function calleeName(expr: ts.Expression): string | null {
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
  if (ts.isParenthesizedExpression(expr)) return calleeName(expr.expression);
  return null;
}

function unique<T>(arr: T[]): T[] {
  return [...new Set(arr)];
}
