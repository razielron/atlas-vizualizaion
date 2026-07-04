/**
 * Store (state management) — the first pattern-aware design (spec §4 Layer 2).
 *
 * Instead of drawing a store as a generic box, we render its *native* anatomy:
 * state shape, actions, and subscribers — and highlight exactly which of those
 * changed. "This store gained an action and a state field."
 */
import type { ChangeFlag } from "../../model/change.js";
import type { AtlasModel, DesignInstance } from "../../model/types.js";
import { esc, flagClass } from "../../util/html.js";
import { type DesignType, partFlagKey } from "../types.js";

const LIB_BY_SIGNAL: Record<string, string> = {
  "store-call:create": "zustand",
  "store-call:createStore": "redux",
  "store-call:configureStore": "redux-toolkit",
  "store-call:createSlice": "redux-toolkit",
  "store-call:defineStore": "pinia",
  "store-call:writable": "svelte",
  "store-call:readable": "svelte",
  "store-call:atom": "jotai",
  "store-call:reactive": "vue",
  "store-call:observable": "mobx",
  "store-call:signal": "signals",
};

export const storeDesign: DesignType = {
  id: "store",
  title: "Store",
  layer: 2,
  description: "State container: state shape + actions + subscribers.",
  parts: [
    { key: "state", singular: "state field", plural: "state fields" },
    { key: "actions", singular: "action", plural: "actions" },
    { key: "subscribers", singular: "subscriber", plural: "subscribers" },
  ],

  detect({ model }) {
    const out: DesignInstance[] = [];
    for (const node of Object.values(model.nodes)) {
      if (node.layer !== 2) continue;
      const signals = node.signals ?? [];
      const storeSignal = signals.find((s) => s.startsWith("store-call:"));
      const classStore =
        node.kind === "class" &&
        (node.meta?.bases as string[] | undefined)?.some((b) => /store/i.test(b));
      if (!storeSignal && !classStore) continue;

      const state = ((node.meta?.fields as string[]) ?? []).slice();
      const actions = ((node.meta?.produces as string[]) ?? []).slice();
      const subscribers = subscribersOf(model, node.id);
      const library = storeSignal ? LIB_BY_SIGNAL[storeSignal] ?? "custom" : "class-based";

      const evidence: string[] = [];
      if (storeSignal) evidence.push(`${library} \`${storeSignal.split(":")[1]}(...)\` call`);
      if (classStore) evidence.push(`class extends ${(node.meta?.bases as string[]).join(", ")}`);
      if (state.length) evidence.push(`state: ${state.join(", ")}`);
      if (actions.length) evidence.push(`actions: ${actions.join(", ")}`);

      out.push({
        id: `design:store:${node.id}`,
        type: "store",
        title: node.name,
        nodeIds: [node.id, ...subscribers.ids],
        anchorId: node.id,
        confidence: storeSignal ? 0.92 : 0.62,
        evidence,
        data: { state, actions, subscribers: subscribers.names, library },
      });
    }
    return out;
  },

  summarize(instance, partFlags) {
    const bits: string[] = [];
    for (const [key, label] of [
      ["actions", "action"],
      ["state", "state field"],
    ] as const) {
      const added = itemsWithFlag(instance, key, partFlags, "added");
      const removed = itemsWithFlag(instance, key, partFlags, "removed");
      if (added.length) bits.push(`+${added.length} ${plural(label, added.length)} (${added.join(", ")})`);
      if (removed.length) bits.push(`−${removed.length} ${plural(label, removed.length)} (${removed.join(", ")})`);
    }
    const lib = instance.data.library as string;
    const head = `Store \`${instance.title}\`${lib ? ` (${lib})` : ""}`;
    return bits.length ? `${head}: ${bits.join("; ")}.` : `${head}: internals changed.`;
  },

  render(instance, ctx) {
    const state = (instance.data.state as string[]) ?? [];
    const actions = (instance.data.actions as string[]) ?? [];
    const subscribers = (instance.data.subscribers as string[]) ?? [];
    const lib = instance.data.library as string;
    const href = ctx.link(instance.anchorId);

    return `
<div class="design design-store${ctx.changed ? " is-changed" : ""}">
  <div class="design-head">
    <span class="design-kind">store</span>
    <a class="design-title" href="${esc(href)}">${esc(instance.title)}</a>
    ${lib ? `<span class="design-lib">${esc(lib)}</span>` : ""}
  </div>
  <div class="store-cols">
    ${chipCol("State", "state", state, instance, ctx.partFlags)}
    ${chipCol("Actions", "actions", actions, instance, ctx.partFlags)}
    ${chipCol("Subscribers", "subscribers", subscribers, instance, ctx.partFlags)}
  </div>
</div>`.trim();
  },
};

function chipCol(
  label: string,
  key: string,
  items: string[],
  _instance: DesignInstance,
  partFlags: Record<string, ChangeFlag>,
): string {
  const chips = items.length
    ? items
        .map((it) => {
          const flag = partFlags[partFlagKey(key, it)];
          return `<span class="chip${flagClass(flag)}">${esc(it)}</span>`;
        })
        .join("")
    : `<span class="chip chip-empty">—</span>`;
  return `<div class="store-col"><div class="store-col-label">${esc(label)}</div><div class="chips">${chips}</div></div>`;
}

function subscribersOf(model: AtlasModel, symbolNodeId: string): { ids: string[]; names: string[] } {
  const owner = model.nodes[symbolNodeId]?.parent; // the module that defines the store
  if (!owner) return { ids: [], names: [] };
  const ids: string[] = [];
  const names: string[] = [];
  for (const e of model.edges) {
    if (e.kind === "imports" && e.to === owner && e.from !== owner) {
      const mod = model.nodes[e.from];
      if (mod) {
        ids.push(mod.id);
        names.push(shortName(mod.name));
      }
    }
  }
  return { ids: unique(ids), names: unique(names) };
}

function shortName(path: string): string {
  const base = path.split("/").pop() ?? path;
  return base.replace(/\.[jt]sx?$/, "").replace(/\.py$/, "");
}

function itemsWithFlag(
  instance: DesignInstance,
  key: string,
  partFlags: Record<string, ChangeFlag>,
  flag: ChangeFlag,
): string[] {
  const items = (instance.data[key] as string[]) ?? [];
  return items.filter((it) => partFlags[partFlagKey(key, it)] === flag);
}

function plural(word: string, n: number): string {
  return n === 1 ? word : `${word}s`;
}

function unique<T>(a: T[]): T[] {
  return [...new Set(a)];
}
