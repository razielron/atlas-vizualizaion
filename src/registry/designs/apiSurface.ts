/**
 * API surface / contracts — the route table of a service, rendered as a list of
 * method + path rows. A change reads as "API auth: +1 route (POST /logout)".
 */
import type { ChangeFlag } from "../../model/change.js";
import type { DesignInstance } from "../../model/types.js";
import { esc, flagClass } from "../../util/html.js";
import { type DesignType, partFlagKey } from "../types.js";

export const apiSurfaceDesign: DesignType = {
  id: "api-surface",
  title: "API surface",
  layer: 3,
  description: "The set of HTTP routes exposed by a service.",
  parts: [{ key: "routes", singular: "route", plural: "routes" }],

  detect({ model }) {
    // Group route nodes by the service that exposes them.
    const byService = new Map<string, { label: string; nodeId: string; line?: number; file?: string }[]>();
    for (const e of model.edges) {
      if (e.kind !== "routes") continue;
      const from = model.nodes[e.from];
      const to = model.nodes[e.to];
      if (!from || from.kind !== "service" || !to || to.kind !== "route") continue;
      const arr = byService.get(from.id) ?? [];
      arr.push({ label: to.name, nodeId: to.id, line: to.loc?.startLine, file: to.loc?.file });
      byService.set(from.id, arr);
    }

    const out: DesignInstance[] = [];
    for (const [svcId, routes] of byService) {
      const svc = model.nodes[svcId];
      if (!svc) continue;
      const sorted = dedupeByLabel(routes).sort((a, b) => a.label.localeCompare(b.label));
      const routeMap: Record<string, string> = {};
      for (const r of sorted) routeMap[r.label] = r.nodeId;
      out.push({
        id: `design:api:${svcId}`,
        type: "api-surface",
        title: svc.name,
        nodeIds: [svcId, ...sorted.map((r) => r.nodeId)],
        anchorId: svcId,
        confidence: 1,
        evidence: [`${sorted.length} route${sorted.length === 1 ? "" : "s"} in service ${svc.name}`],
        data: { routes: sorted.map((r) => r.label), routeMap },
      });
    }
    return out;
  },

  summarize(instance, partFlags) {
    const added = itemsWithFlag(instance, partFlags, "added");
    const removed = itemsWithFlag(instance, partFlags, "removed");
    const bits: string[] = [];
    if (added.length) bits.push(`+${added.length} route${added.length > 1 ? "s" : ""} (${added.join(", ")})`);
    if (removed.length) bits.push(`−${removed.length} (${removed.join(", ")})`);
    return bits.length
      ? `API \`${instance.title}\`: ${bits.join("; ")}.`
      : `API \`${instance.title}\`: a route handler changed.`;
  },

  render(instance, ctx) {
    const routes = (instance.data.routes as string[]) ?? [];
    const routeMap = (instance.data.routeMap as Record<string, string>) ?? {};
    const rows = routes
      .map((label) => {
        const flag = ctx.partFlags[partFlagKey("routes", label)];
        const [method, ...rest] = label.split(" ");
        const href = routeMap[label] ? ctx.link(routeMap[label]) : "#";
        return `<a class="route-row${flagClass(flag)}" href="${esc(href)}"><span class="route-method m-${esc(method.toLowerCase())}">${esc(method)}</span><span class="route-path">${esc(rest.join(" "))}</span></a>`;
      })
      .join("");
    return `
<div class="design design-api${ctx.changed ? " is-changed" : ""}">
  <div class="design-head"><span class="design-kind">api</span><span class="design-title">${esc(instance.title)}</span><span class="design-lib">${routes.length} routes</span></div>
  <div class="route-table">${rows || '<span class="chip chip-empty">no routes</span>'}</div>
</div>`.trim();
  },
};

function dedupeByLabel<T extends { label: string }>(arr: T[]): T[] {
  const seen = new Set<string>();
  return arr.filter((r) => (seen.has(r.label) ? false : (seen.add(r.label), true)));
}

function itemsWithFlag(
  instance: DesignInstance,
  partFlags: Record<string, ChangeFlag>,
  flag: ChangeFlag,
): string[] {
  const routes = (instance.data.routes as string[]) ?? [];
  return routes.filter((r) => partFlags[partFlagKey("routes", r)] === flag);
}
