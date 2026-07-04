/**
 * Python fact extraction via structural heuristics.
 *
 * Python has no bundled compiler API in Node, so we scan indentation-structured
 * source directly. Every fact still traces to a concrete line of real source
 * (def/class/import/decorator) — we extract, we do not invent.
 */
import {
  emptyFileFacts,
  type FileFacts,
  type RouteFact,
  type SymbolFact,
} from "./facts.js";

const DEF_RE = /^(\s*)def\s+([A-Za-z_]\w*)\s*\(/;
const CLASS_RE = /^(\s*)class\s+([A-Za-z_]\w*)\s*(\(([^)]*)\))?\s*:/;
const IMPORT_RE = /^\s*import\s+(.+)$/;
const FROM_RE = /^\s*from\s+(\S+)\s+import\s+(.+)$/;
const DECORATOR_RE = /^\s*@([\w.]+)\s*(\((.*)\))?/;
const ASSIGN_RE = /^(\s*)([A-Za-z_]\w*)\s*(:[^=]+)?=\s*/;
const SELF_ASSIGN_RE = /^\s*self\.([A-Za-z_]\w*)\s*(:[^=]+)?=/;
const HTTP_DECORATOR_RE = /^(app|router|api|blueprint|bp)\.(get|post|put|delete|patch|route)$/i;
const EVENT_RE = /\.(emit|publish|dispatch|on|subscribe|consume)\s*\(\s*['"]([^'"]+)['"]/g;
const FACTORY_NAME = /^(create|make|build|from|of)_|_factory$|^make[A-Z]|Factory$/;

function indentOf(line: string): number {
  const m = /^(\s*)/.exec(line);
  return m ? m[1].replace(/\t/g, "    ").length : 0;
}

function blockEnd(lines: string[], startIdx: number, headerIndent: number): number {
  for (let i = startIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === "") continue;
    if (line.trim().startsWith("#")) continue;
    if (indentOf(line) <= headerIndent) return i; // exclusive
  }
  return lines.length;
}

export function parsePyFile(relPath: string, text: string): FileFacts {
  const lines = text.split("\n");
  const facts = emptyFileFacts(relPath, "py", lines.length);
  let pendingDecorators: { name: string; args: string; line: number }[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === "") continue;

    const dec = DECORATOR_RE.exec(line);
    if (dec) {
      pendingDecorators.push({ name: dec[1], args: dec[3] ?? "", line: i + 1 });
      continue;
    }

    const imp = IMPORT_RE.exec(line) && !FROM_RE.test(line) ? IMPORT_RE.exec(line) : null;
    if (imp) {
      for (const part of imp[1].split(",")) {
        const name = part.trim().split(/\s+as\s+/)[0].trim();
        if (name)
          facts.imports.push({ source: name, names: ["*"], line: i + 1, external: !name.startsWith(".") });
      }
      pendingDecorators = [];
      continue;
    }

    const from = FROM_RE.exec(line);
    if (from) {
      const source = from[1];
      const names = from[2].split(",").map((n) => n.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean);
      facts.imports.push({ source, names, line: i + 1, external: !source.startsWith(".") });
      pendingDecorators = [];
      continue;
    }

    const cls = CLASS_RE.exec(line);
    if (cls && indentOf(line) === 0) {
      const headerIndent = 0;
      const end = blockEnd(lines, i, headerIndent);
      const bases = (cls[4] ?? "").split(",").map((b) => b.trim().split("[")[0]).filter(Boolean);
      const sym = mkSymbol(cls[2], "class", i + 1, end, headerIndent, lines, facts, pendingDecorators);
      sym.bases = bases;
      if (bases.length) sym.signals.push(`extends:${bases.join(",")}`);
      collectClassBody(lines, i, end, headerIndent, sym, facts);
      facts.symbols.push(sym);
      pendingDecorators = [];
      i = end - 1;
      continue;
    }

    const def = DEF_RE.exec(line);
    if (def && indentOf(line) === 0) {
      const end = blockEnd(lines, i, 0);
      const sym = mkSymbol(def[2], "function", i + 1, end, 0, lines, facts, pendingDecorators);
      if (FACTORY_NAME.test(def[2])) sym.signals.push("factory-name");
      facts.symbols.push(sym);
      pendingDecorators = [];
      i = end - 1;
      continue;
    }

    const assign = ASSIGN_RE.exec(line);
    if (assign && assign[1] === "") {
      const name = assign[2];
      facts.symbols.push({
        name,
        kind: "variable",
        exported: !name.startsWith("_"),
        startLine: i + 1,
        endLine: i + 1,
        calls: [],
        decorators: [],
        signals: [],
        fields: [],
        produces: [],
        bases: [],
      });
    }
    pendingDecorators = [];
  }

  collectEvents(text, facts);
  return facts;
}

function mkSymbol(
  name: string,
  kind: SymbolFact["kind"],
  startLine: number,
  endExclusive: number,
  headerIndent: number,
  lines: string[],
  facts: FileFacts,
  decorators: { name: string; args: string; line: number }[],
): SymbolFact {
  const sym: SymbolFact = {
    name,
    kind,
    exported: !name.startsWith("_"),
    startLine,
    endLine: endExclusive, // 1-based-ish exclusive end; good enough for mapping
    calls: [],
    decorators: decorators.map((d) => d.name),
    signals: decorators.map((d) => `decorator:${d.name}`),
    fields: [],
    produces: [],
    bases: [],
  };
  // Route decorators -> routes.
  for (const d of decorators) {
    const m = HTTP_DECORATOR_RE.exec(d.name);
    if (m) {
      const method = m[2].toLowerCase();
      const pathMatch = /['"]([^'"]+)['"]/.exec(d.args);
      const route: RouteFact = {
        method: method === "route" ? extractMethods(d.args) : method.toUpperCase(),
        routePath: pathMatch ? pathMatch[1] : "/",
        line: d.line,
        handler: name,
        framework: /flask|blueprint|bp/i.test(d.name) ? "flask" : "fastapi",
      };
      facts.routes.push(route);
    }
  }
  void headerIndent;
  void lines;
  return sym;
}

function extractMethods(args: string): string {
  const m = /methods\s*=\s*\[([^\]]*)\]/.exec(args);
  if (!m) return "GET";
  const methods = m[1].match(/['"](\w+)['"]/g)?.map((s) => s.replace(/['"]/g, "").toUpperCase());
  return methods?.join("|") ?? "GET";
}

function collectClassBody(
  lines: string[],
  startIdx: number,
  endExclusive: number,
  classIndent: number,
  sym: SymbolFact,
  facts: FileFacts,
): void {
  let methodDecorators: { name: string; args: string; line: number }[] = [];
  for (let i = startIdx + 1; i < endExclusive; i++) {
    const line = lines[i];
    if (line.trim() === "") continue;
    const indent = indentOf(line);

    const dec = DECORATOR_RE.exec(line);
    if (dec && indent > classIndent) {
      methodDecorators.push({ name: dec[1], args: dec[3] ?? "", line: i + 1 });
      continue;
    }

    const def = DEF_RE.exec(line);
    if (def && indent > classIndent) {
      sym.produces.push(def[2]);
      for (const d of methodDecorators) {
        sym.signals.push(`method-decorator:${d.name}`);
        const m = HTTP_DECORATOR_RE.exec(d.name);
        if (m) {
          const pathMatch = /['"]([^'"]+)['"]/.exec(d.args);
          facts.routes.push({
            method: m[2] === "route" ? extractMethods(d.args) : m[2].toUpperCase(),
            routePath: pathMatch ? pathMatch[1] : "/",
            line: d.line,
            handler: `${sym.name}.${def[2]}`,
            framework: "fastapi",
          });
        }
      }
      methodDecorators = [];
      continue;
    }

    // class-level annotated / assigned attributes
    const classAttr = /^(\s*)([A-Za-z_]\w*)\s*(:[^=]+)?=/.exec(line);
    if (classAttr && indent === classIndent + 4) sym.fields.push(classAttr[2]);
    const annotated = /^(\s+)([A-Za-z_]\w*)\s*:\s*\S+\s*$/.exec(line);
    if (annotated && indent === classIndent + 4) sym.fields.push(annotated[2]);

    const selfAttr = SELF_ASSIGN_RE.exec(line);
    if (selfAttr) sym.fields.push(selfAttr[1]);

    methodDecorators = [];
  }
  sym.fields = [...new Set(sym.fields)];
  sym.produces = [...new Set(sym.produces)];
}

function collectEvents(text: string, facts: FileFacts): void {
  const lineIndex = buildLineIndex(text);
  let m: RegExpExecArray | null;
  EVENT_RE.lastIndex = 0;
  while ((m = EVENT_RE.exec(text)) !== null) {
    const api = m[1];
    const produce = ["emit", "publish", "dispatch"].includes(api);
    facts.events.push({
      direction: produce ? "produce" : "consume",
      name: m[2],
      line: lineIndex(m.index),
      api,
    });
  }
}

function buildLineIndex(text: string): (offset: number) => number {
  const offsets: number[] = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") offsets.push(i + 1);
  return (offset: number) => {
    let lo = 0;
    let hi = offsets.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (offsets[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}
