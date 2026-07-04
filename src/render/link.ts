import type { AtlasModel } from "../model/types.js";

export interface LinkOptions {
  /** Editor scheme for click-to-code. "vscode" | "none" | a custom prefix. */
  editor?: string;
}

export interface Linker {
  href(nodeId: string): string;
  ref(nodeId: string): string; // "path:line" text form
}

/** Build click-to-code links from a node's real source location. */
export function makeLinker(model: AtlasModel, opts: LinkOptions = {}): Linker {
  const editor = opts.editor ?? "vscode";
  const root = model.repo.root.split("\\").join("/");

  const locOf = (nodeId: string): { file: string; line: number } | null => {
    const node = model.nodes[nodeId];
    if (!node?.loc) return null;
    return { file: node.loc.file, line: node.loc.startLine };
  };

  return {
    href(nodeId: string): string {
      const loc = locOf(nodeId);
      if (!loc) return "#";
      if (editor === "none") return "#";
      const abs = `${root}/${loc.file}`;
      if (editor === "vscode") return `vscode://file/${abs}:${loc.line}`;
      return `${editor}${abs}:${loc.line}`;
    },
    ref(nodeId: string): string {
      const loc = locOf(nodeId);
      return loc ? `${loc.file}:${loc.line}` : "";
    },
  };
}
