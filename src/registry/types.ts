/**
 * The Visualization Registry (spec §5).
 *
 * Each DesignType bundles the three things that make a design "native":
 *   1. detect()   — how to recognize this design in the model (grounded heuristics)
 *   2. parts      — what constitutes the design, so diffing knows what "changed" means
 *   3. render()   — the dedicated visual vocabulary for it (store as a store, ...)
 *
 * The registry is deliberately thin and data-driven so the catalog can later be
 * fetched at runtime (the live-registry pattern) without changing this contract.
 */
import type { ChangeFlag } from "../model/change.js";
import type { AtlasModel, DesignInstance, Layer } from "../model/types.js";
import type { FileFacts } from "../scan/facts.js";

export interface DetectContext {
  model: AtlasModel;
  facts: Record<string, FileFacts>;
}

/** A named collection of items inside a design (state fields, actions, routes, ...). */
export interface PartSpec {
  /** Key into DesignInstance.data holding a string[] of item names. */
  key: string;
  singular: string;
  plural: string;
}

export interface RenderContext {
  model: AtlasModel;
  /** Per-part change flags, keyed `"<partKey>:<item>"`. Empty when not part of a change. */
  partFlags: Record<string, ChangeFlag>;
  /** Whether this instance participates in the current change. */
  changed: boolean;
  /** Build a click-to-code href for a node id (renderer supplies this). */
  link: (nodeId: string) => string;
}

export interface DesignType {
  id: string;
  title: string;
  layer: Layer;
  description: string;
  /** Parts that make up this design — drives generic diff semantics. */
  parts: PartSpec[];
  detect(ctx: DetectContext): DesignInstance[];
  /** One-line, grounded summary of what changed for an instance (uses partFlags). */
  summarize(instance: DesignInstance, partFlags: Record<string, ChangeFlag>): string;
  /** Render the design's native visual as an HTML fragment. */
  render(instance: DesignInstance, ctx: RenderContext): string;
}

export function partFlagKey(partKey: string, item: string): string {
  return `${partKey}:${item}`;
}
