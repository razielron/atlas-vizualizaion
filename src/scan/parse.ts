import type { Lang } from "../model/types.js";
import type { FileFacts } from "./facts.js";
import { parsePyFile } from "./py.js";
import { parseTsFile } from "./ts.js";

/** Dispatch a file to the right language extractor. */
export function parseFile(relPath: string, text: string, lang: Lang): FileFacts {
  if (lang === "py") return parsePyFile(relPath, text);
  return parseTsFile(relPath, text, lang);
}
