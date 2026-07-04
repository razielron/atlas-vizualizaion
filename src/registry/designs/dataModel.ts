/**
 * Data model / schema — entities and their fields, rendered as ER-style boxes.
 * A change reads as "entity User gained field `role`".
 */
import type { ChangeFlag } from "../../model/change.js";
import type { AtlasNode, DesignInstance } from "../../model/types.js";
import { esc, flagClass } from "../../util/html.js";
import { type DesignType, partFlagKey } from "../types.js";

const ENTITY_BASE = /^(BaseModel|Model|models\.Model|Base|Document|Entity|Schema)$/;
const ENTITY_DECORATOR = /^(Entity|Table|model|Schema)$/;
const NON_ENTITY_NAME = /(Props|Options|Config|Context|Params|Args|Handler|Service|Controller)$/;

export const dataModelDesign: DesignType = {
  id: "data-model",
  title: "Data model",
  layer: 2,
  description: "A schema entity: a named record with a set of fields.",
  parts: [{ key: "fields", singular: "field", plural: "fields" }],

  detect({ model }) {
    const out: DesignInstance[] = [];
    for (const node of Object.values(model.nodes)) {
      if (node.layer !== 2) continue;
      const fields = ((node.meta?.fields as string[]) ?? []).slice();
      if (fields.length < 2) continue;

      const classification = classifyEntity(node, fields);
      if (!classification) continue;

      out.push({
        id: `design:entity:${node.id}`,
        type: "data-model",
        title: node.name,
        nodeIds: [node.id],
        anchorId: node.id,
        confidence: classification.confidence,
        evidence: [classification.reason, `fields: ${fields.join(", ")}`],
        data: { fields, kind: node.kind },
      });
    }
    return out;
  },

  summarize(instance, partFlags) {
    const added = itemsWithFlag(instance, partFlags, "added");
    const removed = itemsWithFlag(instance, partFlags, "removed");
    const bits: string[] = [];
    if (added.length) bits.push(`gained ${added.map((f) => `\`${f}\``).join(", ")}`);
    if (removed.length) bits.push(`removed ${removed.map((f) => `\`${f}\``).join(", ")}`);
    return bits.length
      ? `Entity \`${instance.title}\` ${bits.join(", ")}.`
      : `Entity \`${instance.title}\`: shape changed.`;
  },

  render(instance, ctx) {
    const fields = (instance.data.fields as string[]) ?? [];
    const href = ctx.link(instance.anchorId);
    const rows = fields
      .map((f) => {
        const flag = ctx.partFlags[partFlagKey("fields", f)];
        return `<div class="entity-field${flagClass(flag)}">${esc(f)}</div>`;
      })
      .join("");
    return `
<div class="design design-entity${ctx.changed ? " is-changed" : ""}">
  <div class="entity-head"><a href="${esc(href)}">${esc(instance.title)}</a></div>
  <div class="entity-fields">${rows}</div>
</div>`.trim();
  },
};

function classifyEntity(
  node: AtlasNode,
  fields: string[],
): { confidence: number; reason: string } | null {
  const bases = (node.meta?.bases as string[]) ?? [];
  const decorators = (node.meta?.decorators as string[]) ?? [];
  if (bases.some((b) => ENTITY_BASE.test(b))) {
    return { confidence: 0.9, reason: `extends ${bases.join(", ")}` };
  }
  if (decorators.some((d) => ENTITY_DECORATOR.test(d))) {
    return { confidence: 0.9, reason: `@${decorators.find((d) => ENTITY_DECORATOR.test(d))} decorated` };
  }
  // Structural entity: exported interface/type with enough fields, not a props bag.
  if (
    (node.kind === "interface" || node.kind === "type") &&
    node.exported &&
    fields.length >= 3 &&
    !NON_ENTITY_NAME.test(node.name)
  ) {
    return { confidence: 0.5, reason: `exported ${node.kind} with ${fields.length} fields` };
  }
  return null;
}

function itemsWithFlag(
  instance: DesignInstance,
  partFlags: Record<string, ChangeFlag>,
  flag: ChangeFlag,
): string[] {
  const fields = (instance.data.fields as string[]) ?? [];
  return fields.filter((f) => partFlags[partFlagKey("fields", f)] === flag);
}
