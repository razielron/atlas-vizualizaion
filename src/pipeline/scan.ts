/**
 * Full scan: build the base graph, then run design detection over it, and tag
 * anchor nodes with the designs they participate in. This is the "cold start"
 * that produces the persistent model.
 */
import type { AtlasModel } from "../model/types.js";
import { recomputeStats } from "../model/types.js";
import { detectDesigns } from "../registry/index.js";
import { buildBaseModel, type ScanResult } from "../scan/build.js";
import type { FileFacts } from "../scan/facts.js";
import type { WalkOptions } from "../util/walk.js";

export function scanRepo(root: string, opts: WalkOptions = {}): ScanResult {
  const { model, facts } = buildBaseModel(root, opts);
  attachDesigns(model, facts);
  return { model, facts };
}

/** (Re)run detection on an already-built model and attach results. */
export function attachDesigns(model: AtlasModel, facts: Record<string, FileFacts>): void {
  const designs = detectDesigns(model, facts);
  model.designs = designs;

  // Tag anchor nodes so layer-2 rendering can badge "this is a store/factory/...".
  for (const d of designs) {
    const anchor = model.nodes[d.anchorId];
    if (!anchor) continue;
    const tags = new Set((anchor.meta?.designTypes as string[]) ?? []);
    tags.add(d.type);
    anchor.meta = { ...anchor.meta, designTypes: [...tags] };
  }
  recomputeStats(model);
}
