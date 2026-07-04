export const ARTIFACT_CSS = String.raw`
:root {
  --bg: #0d1117;
  --panel: #161b22;
  --panel-2: #1c2230;
  --border: #2a3038;
  --text: #e6edf3;
  --muted: #8b949e;
  --accent: #58a6ff;
  --added: #3fb950;
  --added-bg: rgba(63,185,80,.14);
  --removed: #f85149;
  --removed-bg: rgba(248,81,73,.14);
  --modified: #d29922;
  --modified-bg: rgba(210,153,34,.14);
  --blast: #a371f7;
  --blast-bg: rgba(163,113,247,.12);
}
* { box-sizing: border-box; }
body {
  margin: 0; background: var(--bg); color: var(--text);
  font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
code, .mono { font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace; }

.wrap { max-width: 1180px; margin: 0 auto; padding: 24px 20px 80px; }

header.app { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; margin-bottom: 4px; }
header.app h1 { font-size: 20px; margin: 0; letter-spacing: .3px; }
header.app .sub { color: var(--muted); font-size: 13px; }
.badge { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; border: 1px solid var(--border); }
.badge.alt-system { color: var(--removed); border-color: var(--removed); }
.badge.alt-design { color: var(--modified); border-color: var(--modified); }
.badge.alt-flow { color: var(--accent); border-color: var(--accent); }
.badge.alt-code { color: var(--added); border-color: var(--added); }
.badge.alt-none { color: var(--muted); }

.grounding { margin: 10px 0 20px; color: var(--muted); font-size: 12px; }
.grounding .dot { display:inline-block; width:8px; height:8px; border-radius:50%; margin: 0 4px 0 12px; vertical-align: middle; }

.card { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 16px; margin: 14px 0; }
.card h2 { font-size: 14px; text-transform: uppercase; letter-spacing: .08em; color: var(--muted); margin: 0 0 12px; }

/* proportionality note */
.prop-skip { border-left: 3px solid var(--muted); background: var(--panel-2); }

/* intent split */
.intent { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; }
.intent .col { border: 1px solid var(--border); border-radius: 10px; padding: 12px; background: var(--panel); }
.intent .col.side { border-color: var(--modified); box-shadow: 0 0 0 1px var(--modified-bg); }
.intent .col.blast { border-color: var(--blast); }
.intent .col h3 { margin: 0 0 8px; font-size: 13px; display:flex; align-items:center; gap:8px; }
.intent .col.side h3::after { content: "eyes here"; font-size: 10px; color: var(--modified); border:1px solid var(--modified); padding:1px 6px; border-radius: 999px; }
.intent .count { font-variant-numeric: tabular-nums; color: var(--muted); font-weight: 600; }
.node-line { display:flex; align-items:center; gap: 8px; padding: 3px 0; font-size: 13px; }
.node-line .k { color: var(--muted); font-size: 11px; min-width: 62px; }
.node-line .reason { color: var(--muted); font-size: 11px; }

/* narrative */
.story { counter-reset: step; }
.story .step { display:flex; gap: 12px; padding: 8px 0; border-bottom: 1px dashed var(--border); }
.story .step:last-child { border-bottom: 0; }
.story .num { counter-increment: step; }
.story .num::before { content: counter(step); display:grid; place-items:center; width: 24px; height: 24px; border-radius: 50%; background: var(--panel-2); border: 1px solid var(--border); color: var(--accent); font-weight: 700; font-size: 12px; }
.story .txt code { background: var(--panel-2); padding: 0 4px; border-radius: 4px; }
.story .inferred { color: var(--muted); font-size: 10px; border:1px solid var(--border); padding: 0 5px; border-radius: 999px; margin-left: 6px; }

/* layer tabs */
.tabs { display:flex; gap: 4px; margin: 22px 0 0; flex-wrap: wrap; }
.tabs button { background: var(--panel); color: var(--muted); border: 1px solid var(--border); border-bottom: none; border-radius: 8px 8px 0 0; padding: 8px 14px; cursor: pointer; font-size: 13px; }
.tabs button .n { color: var(--text); font-weight: 600; }
.tabs button.active { background: var(--panel-2); color: var(--text); box-shadow: inset 0 2px 0 var(--accent); }
.layer { display:none; border: 1px solid var(--border); border-radius: 0 10px 10px 10px; background: var(--panel-2); padding: 16px; min-height: 200px; }
.layer.active { display:block; }
.layer .hint { color: var(--muted); font-size: 12px; margin: -4px 0 14px; }

/* graph (system) */
.graph { position: relative; }
.graph .services { display:flex; gap: 18px; align-items: flex-start; flex-wrap: wrap; position: relative; z-index: 2; }
.svc { border: 1px solid var(--border); border-radius: 10px; background: var(--panel); min-width: 190px; flex: 1 1 200px; }
.svc > .svc-h { padding: 8px 12px; border-bottom: 1px solid var(--border); font-weight: 600; font-size: 13px; display:flex; justify-content: space-between; }
.svc > .svc-h .svc-kind { color: var(--muted); font-size: 10px; text-transform: uppercase; }
.svc .mods { padding: 8px; display:flex; flex-direction: column; gap: 6px; }
.mod { border: 1px solid var(--border); border-radius: 7px; padding: 6px 9px; background: var(--panel-2); font-size: 12px; cursor: pointer; display:flex; justify-content: space-between; align-items:center; }
.mod .mono { color: var(--text); }
.mod .m-meta { color: var(--muted); font-size: 10px; }
.infra-lane { margin-top: 14px; display:flex; gap: 8px; flex-wrap: wrap; }
.infra { border:1px solid var(--border); border-radius: 8px; padding: 6px 10px; font-size: 12px; background: var(--panel); display:flex; gap: 6px; align-items:center; }
.infra .ico { font-size: 13px; }

/* change flags (shared) */
.flag-added, .mod.flag-added, .infra.flag-added { border-color: var(--added) !important; background: var(--added-bg); }
.flag-removed, .mod.flag-removed { border-color: var(--removed) !important; background: var(--removed-bg); text-decoration: line-through; opacity: .85; }
.flag-modified, .mod.flag-modified { border-color: var(--modified) !important; background: var(--modified-bg); }
.mod.flag-blast, .flag-blast { border-style: dashed !important; border-color: var(--blast) !important; box-shadow: 0 0 0 3px var(--blast-bg); }

/* edge overlay */
svg.edges { position:absolute; inset:0; width:100%; height:100%; z-index: 1; pointer-events: none; overflow: visible; }
svg.edges path { fill:none; stroke: var(--border); stroke-width: 1.4; }
svg.edges path.hot { stroke: var(--blast); stroke-width: 2; stroke-dasharray: 4 3; }

/* designs (layer 2) */
.design { border:1px solid var(--border); border-radius: 10px; background: var(--panel); padding: 12px; margin: 10px 0; }
.design.is-changed { box-shadow: 0 0 0 1px var(--modified-bg); }
.design-head { display:flex; align-items:center; gap: 8px; margin-bottom: 10px; }
.design-kind { font-size: 10px; text-transform: uppercase; letter-spacing: .06em; color: var(--bg); background: var(--accent); padding: 1px 7px; border-radius: 999px; font-weight: 700; }
.design-title { font-weight: 600; font-size: 14px; }
.design-lib { color: var(--muted); font-size: 11px; margin-left: auto; }
.store-cols { display:grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.store-col-label { font-size: 11px; color: var(--muted); text-transform: uppercase; margin-bottom: 5px; }
.chips { display:flex; flex-wrap: wrap; gap: 5px; }
.chip { font-size: 12px; padding: 2px 8px; border-radius: 6px; background: var(--panel-2); border: 1px solid var(--border); font-family: ui-monospace, monospace; }
.chip.chip-empty { color: var(--muted); }
.chip.flag-added { background: var(--added-bg); border-color: var(--added); color: var(--added); }
.chip.flag-removed { background: var(--removed-bg); border-color: var(--removed); color: var(--removed); text-decoration: line-through; }
.chip.flag-modified { background: var(--modified-bg); border-color: var(--modified); }

.factory-fan { display:flex; align-items:center; gap: 12px; flex-wrap: wrap; }
.factory-source { font-family: ui-monospace, monospace; border:1px solid var(--accent); border-radius: 8px; padding: 6px 10px; background: var(--panel-2); }
.factory-arrow { color: var(--muted); font-size: 18px; }
.products { display:flex; gap: 6px; flex-wrap: wrap; }
.product { border:1px solid var(--border); border-radius: 7px; padding: 5px 10px; font-family: ui-monospace, monospace; font-size: 12px; background: var(--panel-2); }
.product.flag-added { border-color: var(--added); background: var(--added-bg); color: var(--added); }
.product.flag-removed { border-color: var(--removed); background: var(--removed-bg); text-decoration: line-through; }

.design-entity { display:inline-block; min-width: 180px; vertical-align: top; margin-right: 10px; }
.entity-head { background: var(--panel-2); border-bottom:1px solid var(--border); padding: 6px 10px; font-weight: 700; margin: -12px -12px 8px; border-radius: 10px 10px 0 0; }
.entity-field { font-family: ui-monospace, monospace; font-size: 12px; padding: 2px 6px; border-radius: 4px; }
.entity-field.flag-added { background: var(--added-bg); color: var(--added); }
.entity-field.flag-removed { background: var(--removed-bg); color: var(--removed); text-decoration: line-through; }

.route-table { display:flex; flex-direction: column; gap: 4px; }
.route-row { display:flex; gap: 10px; align-items:center; padding: 5px 8px; border-radius: 6px; border:1px solid transparent; }
.route-row:hover { background: var(--panel-2); }
.route-row.flag-added { background: var(--added-bg); }
.route-row.flag-removed { background: var(--removed-bg); text-decoration: line-through; }
.route-method { font-family: ui-monospace, monospace; font-size: 11px; font-weight: 700; min-width: 52px; text-align: center; padding: 1px 0; border-radius: 4px; border:1px solid var(--border); }
.route-method.m-get { color: var(--added); } .route-method.m-post { color: var(--modified); }
.route-method.m-put { color: var(--accent); } .route-method.m-delete { color: var(--removed); } .route-method.m-patch { color: var(--blast); }
.route-path { font-family: ui-monospace, monospace; font-size: 13px; }

/* code layer */
.file { border:1px solid var(--border); border-radius: 8px; margin: 8px 0; overflow: hidden; }
.file-h { display:flex; justify-content: space-between; align-items:center; padding: 8px 12px; background: var(--panel); font-family: ui-monospace, monospace; font-size: 13px; }
.file-h .stat { color: var(--muted); font-size: 11px; }
.file-h .plus { color: var(--added); } .file-h .minus { color: var(--removed); }
.file-symbols { padding: 6px 12px; display:flex; flex-wrap: wrap; gap: 6px; }
.sym-pill { font-size: 11px; font-family: ui-monospace, monospace; border:1px solid var(--border); border-radius: 6px; padding: 1px 7px; }

.empty { color: var(--muted); font-style: italic; padding: 8px 0; }
.legend { display:flex; gap: 14px; flex-wrap: wrap; font-size: 11px; color: var(--muted); margin-top: 6px; }
.legend .sw { display:inline-block; width:10px; height:10px; border-radius: 3px; margin-right: 5px; vertical-align: middle; }

footer.app { margin-top: 30px; color: var(--muted); font-size: 11px; border-top: 1px solid var(--border); padding-top: 12px; }

/* popover */
#pop { position: fixed; z-index: 50; display:none; max-width: 340px; background: var(--panel); border:1px solid var(--border); border-radius: 8px; padding: 10px 12px; box-shadow: 0 8px 30px rgba(0,0,0,.5); font-size: 12px; }
#pop h4 { margin: 0 0 6px; font-size: 13px; }
#pop .ev { color: var(--muted); margin: 2px 0; }
#pop .inf { color: var(--modified); }
`;
