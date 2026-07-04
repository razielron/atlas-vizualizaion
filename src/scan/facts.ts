/**
 * Extracted facts — the raw, grounded output of a language parser for one file.
 *
 * Facts are deliberately language-agnostic so the model builder and the design
 * detectors never need to know whether the source was TypeScript or Python.
 * Every field here is *extracted* from source, not inferred.
 */
import type { Lang } from "../model/types.js";

export type SymbolKind = "function" | "class" | "interface" | "type" | "enum" | "variable";

export interface SymbolFact {
  name: string;
  kind: SymbolKind;
  exported: boolean;
  startLine: number;
  endLine: number;
  /** Identifier names called inside this symbol's body (best-effort). */
  calls: string[];
  /** Decorators applied to this symbol (TS decorators / Python @decorators). */
  decorators: string[];
  /** Detection signals — short grounded tags consumed by design detectors. */
  signals: string[];
  /** Object-literal / field names, when the symbol has a shape (store state, entity fields). */
  fields: string[];
  /** For factories/stores: named things this symbol constructs or exposes. */
  produces: string[];
  /** Base classes / extends / implements, when applicable. */
  bases: string[];
}

export interface ImportFact {
  source: string; // module specifier as written
  names: string[]; // imported bindings ("*" and "default" are literal placeholders)
  line: number;
  external: boolean; // not a relative/local path
}

export interface RouteFact {
  method: string; // GET/POST/... or "USE"
  routePath: string; // "/users/:id"
  line: number;
  handler?: string; // handler symbol name, when resolvable
  framework: string; // "express" | "fastapi" | "flask" | "next" | ...
}

export interface EventFact {
  direction: "produce" | "consume";
  name: string; // event/channel/topic name
  line: number;
  api: string; // "emit" | "on" | "publish" | "subscribe" | ...
}

export interface FileFacts {
  path: string;
  lang: Lang;
  loc: number;
  symbols: SymbolFact[];
  imports: ImportFact[];
  routes: RouteFact[];
  events: EventFact[];
  /** File-level signals (framework markers etc.). */
  signals: string[];
}

export function emptyFileFacts(path: string, lang: Lang, loc: number): FileFacts {
  return { path, lang, loc, symbols: [], imports: [], routes: [], events: [], signals: [] };
}
