/**
 * Factory — the second pattern-aware design (spec §4 Layer 2).
 *
 * Rendered as a product family: the factory node fans out to the set of product
 * types it constructs. A change reads as "this factory now produces a 4th
 * product type" rather than a generic diff.
 */
import type { ChangeFlag } from "../../model/change.js";
import type { DesignInstance } from "../../model/types.js";
import { esc, flagClass } from "../../util/html.js";
import { type DesignType, partFlagKey } from "../types.js";

export const factoryDesign: DesignType = {
  id: "factory",
  title: "Factory",
  layer: 2,
  description: "A function/class that constructs a family of product types.",
  parts: [{ key: "products", singular: "product type", plural: "product types" }],

  detect({ model }) {
    const out: DesignInstance[] = [];
    for (const node of Object.values(model.nodes)) {
      if (node.layer !== 2) continue;
      const signals = node.signals ?? [];
      const nameSignal = signals.includes("factory-name");
      const multiSignal = signals.includes("constructs-multiple");
      const products = ((node.meta?.produces as string[]) ?? []).filter(isProductType);
      // Require a genuine product family: multiple constructed types, or a
      // factory-named function that constructs at least one type.
      const qualifies = (multiSignal && products.length >= 2) || (nameSignal && products.length >= 1);
      if (!qualifies) continue;

      const confidence = nameSignal && multiSignal ? 0.9 : multiSignal ? 0.72 : 0.6;
      const evidence: string[] = [];
      if (nameSignal) evidence.push("factory-style name");
      if (multiSignal) evidence.push("constructs multiple types");
      evidence.push(`products: ${products.join(", ")}`);

      out.push({
        id: `design:factory:${node.id}`,
        type: "factory",
        title: node.name,
        nodeIds: [node.id],
        anchorId: node.id,
        confidence,
        evidence,
        data: { products },
      });
    }
    return out;
  },

  summarize(instance, partFlags) {
    const added = withFlag(instance, partFlags, "added");
    const removed = withFlag(instance, partFlags, "removed");
    const total = (instance.data.products as string[]).length;
    if (added.length === 1 && !removed.length) {
      return `Factory \`${instance.title}\` now produces a ${ordinal(total)} product type: \`${added[0]}\`.`;
    }
    const bits: string[] = [];
    if (added.length) bits.push(`+${added.length} product type${added.length > 1 ? "s" : ""} (${added.join(", ")})`);
    if (removed.length) bits.push(`−${removed.length} (${removed.join(", ")})`);
    return bits.length ? `Factory \`${instance.title}\`: ${bits.join("; ")}.` : `Factory \`${instance.title}\`: internals changed.`;
  },

  render(instance, ctx) {
    const products = (instance.data.products as string[]) ?? [];
    const href = ctx.link(instance.anchorId);
    const nodes = products
      .map((p) => {
        const flag = ctx.partFlags[partFlagKey("products", p)];
        return `<div class="product${flagClass(flag)}">${esc(p)}</div>`;
      })
      .join("");
    return `
<div class="design design-factory${ctx.changed ? " is-changed" : ""}">
  <div class="design-head">
    <span class="design-kind">factory</span>
    <a class="design-title" href="${esc(href)}">${esc(instance.title)}</a>
    <span class="design-lib">${products.length} product${products.length === 1 ? "" : "s"}</span>
  </div>
  <div class="factory-fan">
    <div class="factory-source">${esc(instance.title)}()</div>
    <div class="factory-arrow">→</div>
    <div class="products">${nodes || '<span class="chip chip-empty">—</span>'}</div>
  </div>
</div>`.trim();
  },
};

/** Built-in / runtime constructors that are never a domain "product". */
const BUILTIN_CONSTRUCTORS = new Set([
  "Error", "TypeError", "RangeError", "SyntaxError", "EvalError", "ReferenceError",
  "URIError", "AggregateError", "Date", "Map", "Set", "WeakMap", "WeakSet", "Array",
  "Object", "Promise", "RegExp", "Proxy", "Symbol", "Number", "String", "Boolean",
  "Function", "Buffer", "URL", "URLSearchParams", "EventEmitter", "Intl", "Blob",
  "FormData", "Headers", "Request", "Response", "AbortController", "TextEncoder",
  "TextDecoder", "Int8Array", "Uint8Array", "Float32Array", "Float64Array", "DataView",
]);

/** A constructed name is a product type if it looks like a type and isn't a built-in. */
function isProductType(name: string): boolean {
  if (BUILTIN_CONSTRUCTORS.has(name)) return false;
  return /^[A-Z]/.test(name) || name.includes(".");
}

function withFlag(
  instance: DesignInstance,
  partFlags: Record<string, ChangeFlag>,
  flag: ChangeFlag,
): string[] {
  const products = (instance.data.products as string[]) ?? [];
  return products.filter((p) => partFlags[partFlagKey("products", p)] === flag);
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
}
