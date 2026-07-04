/**
 * The registry catalog + generic design-diff semantics.
 *
 * MVP ships 4 instance-producing designs (store, factory, data-model,
 * api-surface) plus 2 graph "views" (service/module architecture on layer 1 and
 * data flow on layer 3) that the renderer draws directly from the graph. All six
 * are listed in the catalog so the surface matches spec §5.
 */
import type { ChangeFlag } from "../model/change.js";
import type { AtlasModel, DesignInstance, Layer } from "../model/types.js";
import type { FileFacts } from "../scan/facts.js";
import { apiSurfaceDesign } from "./designs/apiSurface.js";
import { dataModelDesign } from "./designs/dataModel.js";
import { factoryDesign } from "./designs/factory.js";
import { storeDesign } from "./designs/store.js";
import { type DesignType, partFlagKey } from "./types.js";

/** Instance-producing design types. */
export const REGISTRY: DesignType[] = [storeDesign, factoryDesign, dataModelDesign, apiSurfaceDesign];

export const REGISTRY_BY_ID: Record<string, DesignType> = Object.fromEntries(
  REGISTRY.map((d) => [d.id, d]),
);

export type CatalogKind = "view" | "structure" | "pattern";

export interface CatalogEntry {
  id: string;
  title: string;
  layer: Layer;
  kind: CatalogKind;
  description: string;
}

/** The full advertised catalog, including the two graph-view designs. */
export const CATALOG: CatalogEntry[] = [
  {
    id: "service-module",
    title: "Service / module architecture",
    layer: 1,
    kind: "view",
    description: "Services, modules, external deps, queues and databases.",
  },
  {
    id: "data-model",
    title: "Data model / schema",
    layer: 2,
    kind: "structure",
    description: dataModelDesign.description,
  },
  {
    id: "api-surface",
    title: "API surface / contracts",
    layer: 3,
    kind: "structure",
    description: apiSurfaceDesign.description,
  },
  {
    id: "data-flow",
    title: "Data flow",
    layer: 3,
    kind: "view",
    description: "Control/data flow: request paths and event producers/consumers.",
  },
  { id: "store", title: "Store (state)", layer: 2, kind: "pattern", description: storeDesign.description },
  { id: "factory", title: "Factory", layer: 2, kind: "pattern", description: factoryDesign.description },
];

/** Run every instance-producing detector over the model. */
export function detectDesigns(model: AtlasModel, facts: Record<string, FileFacts>): DesignInstance[] {
  const ctx = { model, facts };
  const out: DesignInstance[] = [];
  for (const d of REGISTRY) {
    try {
      out.push(...d.detect(ctx));
    } catch {
      // A misbehaving detector must never break the whole scan.
    }
  }
  out.sort((a, b) => b.confidence - a.confidence || a.id.localeCompare(b.id));
  return out;
}

export interface DesignDiff {
  parts: Record<string, ChangeFlag>;
  changed: boolean;
  /** New instance augmented with removed items (for strike-through rendering). */
  display: DesignInstance;
}

/**
 * Generic per-part diff: an item present in new-but-not-old is "added", present
 * in old-but-not-new is "removed". The display instance merges removed items
 * back in so the native renderer can show them struck through.
 */
export function diffDesign(
  type: DesignType,
  oldInst: DesignInstance | undefined,
  newInst: DesignInstance,
): DesignDiff {
  const parts: Record<string, ChangeFlag> = {};
  let changed = false;
  const display: DesignInstance = { ...newInst, data: { ...newInst.data } };

  for (const part of type.parts) {
    const oldItems = (oldInst?.data[part.key] as string[]) ?? [];
    const newItems = (newInst.data[part.key] as string[]) ?? [];
    const oldSet = new Set(oldItems);
    const newSet = new Set(newItems);
    const removed = oldItems.filter((it) => !newSet.has(it));

    for (const it of newItems) {
      if (!oldSet.has(it)) {
        parts[partFlagKey(part.key, it)] = "added";
        changed = true;
      }
    }
    for (const it of removed) {
      parts[partFlagKey(part.key, it)] = "removed";
      changed = true;
    }
    // Merge removed items into the display list so they render (struck through).
    display.data[part.key] = [...newItems, ...removed];
  }

  return { parts, changed, display };
}
