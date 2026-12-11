export const NODE_FILL_BY_KIND: Record<string, string> = {
  app: '#1d4ed8',
  lib: '#047857',
  tool: '#6d28d9',
  infra: '#b45309',
  e2e: '#be123c',
  external: '#475569',
  person: '#0e7490',
  'software-system': '#1d4ed8',
  container: '#0e7490',
  component: '#047857',
  'deployment-node': '#b45309',
  core: '#1d4ed8',
  supporting: '#0e7490',
  generic: '#475569',
  aggregate: '#1d4ed8',
  entity: '#047857',
  'value-object': '#6d28d9',
  'domain-event': '#be123c',
  'domain-service': '#b45309',
  policy: '#7e22ce',
  'read-model': '#0e7490',
  port: '#475569',
  'external-model': '#475569',
  'bounded-context': '#1d4ed8',
  subdomain: '#0e7490',
  invariant: '#b91c1c',
  module: '#475569',
  'use-case': '#7e22ce',
  command: '#b45309',
  query: '#0e7490',
  'architecture-decision': '#6d28d9',
  'layer-contract': '#475569',
  verification: '#047857',
  'domain-vision': '#1d4ed8',
  'context-relationship': '#6d28d9',
  term: '#6b7280',
  scenario: '#0e7490',
  'business-rule': '#b91c1c',
  actor: '#0e7490',
  service: '#1d4ed8',
  store: '#b45309',
  queue: '#7e22ce',
  proposed: '#475569',
  accepted: '#047857',
  superseded: '#b45309',
  deprecated: '#6b7280',
  rejected: '#b91c1c',
};

export const FALLBACK_NODE_FILL = '#475569';

export function nodeFillFor(kind: string): string {
  return NODE_FILL_BY_KIND[kind] ?? FALLBACK_NODE_FILL;
}

export const BASE_CSS = `:root {
  color-scheme: light;
  --va-bg: #ffffff;
  --va-surface: #f8fafc;
  --va-tint: #f1f5f9;
  --va-panel: #ffffff;
  --va-border: #e2e8f0;
  --va-border-strong: #cbd5e1;
  --va-text: #0f172a;
  --va-text-soft: #334155;
  --va-muted-strong: #475569;
  --va-muted: #64748b;
  --va-accent: #2563eb;
}
@media (prefers-color-scheme: dark) {
  :root {
    color-scheme: dark;
    --va-bg: #0b1020;
    --va-surface: #121a2f;
    --va-tint: #182238;
    --va-panel: #121a2f;
    --va-border: #263352;
    --va-border-strong: #3b4a6e;
    --va-text: #e8eef9;
    --va-text-soft: #c6d1e4;
    --va-muted-strong: #a9b7d6;
    --va-muted: #93a3c4;
    --va-accent: #4f8dff;
  }
}
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body { font-family: Noto Sans, system-ui, sans-serif; color: var(--va-text); background: var(--va-bg); }
#va-root { display: flex; flex-direction: column; height: 100vh; }
.va-toolbar { display: flex; align-items: center; gap: 16px; padding: 8px 16px; border-bottom: 1px solid var(--va-border); flex-wrap: wrap; }
.va-search { flex: 0 1 240px; padding: 6px 10px; border: 1px solid var(--va-border-strong); border-radius: 6px; font: inherit; color: var(--va-text); background: var(--va-panel); }
.va-legend { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.va-legend-item { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; }
.va-swatch { width: 12px; height: 12px; border-radius: 3px; }
.va-legend-line { width: 18px; height: 0; border-top: 2px solid var(--va-muted); }
.va-legend-line-emphasis { border-top-color: var(--va-accent); border-top-width: 3px; }
.va-legend-line-async { border-top-style: dashed; }
.va-legend-line-control { border-top-style: dotted; }
.va-legend-boundary { width: 12px; height: 12px; border: 1.5px solid var(--va-border-strong); background: var(--va-tint); border-radius: 3px; }
.va-count { margin-left: auto; font-size: 13px; color: var(--va-muted); }
.va-zoom { display: inline-flex; gap: 4px; }
.va-zoom button { min-width: 32px; padding: 4px 8px; border: 1px solid var(--va-border-strong); border-radius: 6px; background: var(--va-panel); color: var(--va-text); font: inherit; font-size: 13px; cursor: pointer; }
.va-zoom button:hover { background: var(--va-tint); }
.va-viewport { position: relative; flex: 1; overflow: hidden; background: var(--va-surface); cursor: grab; }
.va-viewport.va-panning { cursor: grabbing; }
.va-viewport svg { width: 100%; height: 100%; display: block; }`;

export const SCENE_CSS = `.va-boundary rect { fill: var(--va-tint); stroke: var(--va-border-strong); stroke-width: 1.5; }
.va-boundary text { fill: var(--va-muted-strong); font-size: 12px; font-weight: 600; font-family: Noto Sans, system-ui, sans-serif; pointer-events: none; }
.va-edge { fill: none; stroke: var(--va-muted); stroke-width: 1.5; }
.va-edge-implicit { stroke-dasharray: 6 4; }
.va-edge-emphasis { stroke: var(--va-accent); stroke-width: 2.5; }
.va-edge-async { stroke-dasharray: 8 4; }
.va-edge-control { stroke-dasharray: 1.5 4; stroke-linecap: round; }
.va-edge-return { stroke-dasharray: 6 4; }
.va-lifeline { stroke: var(--va-border-strong); stroke-dasharray: 4 4; stroke-width: 1.5; }
.va-activation { fill: var(--va-muted-strong); stroke: var(--va-bg); stroke-width: 1; }
.va-edge-label { fill: var(--va-text-soft); font-size: 11px; font-family: Noto Sans, system-ui, sans-serif; paint-order: stroke; stroke: var(--va-surface); stroke-width: 3px; stroke-linejoin: round; pointer-events: none; }
.va-edge-active, .va-edge-selected { stroke: var(--va-accent); stroke-width: 2.5; }
.va-edge-dim, .va-node-dim { opacity: 0.12; }
.va-node { cursor: pointer; }
.va-node rect { stroke: var(--va-bg); stroke-width: 1.5; }
.va-node text { fill: #ffffff; font-size: 13px; font-family: Noto Sans, system-ui, sans-serif; pointer-events: none; }
.va-node .va-node-sublabel { font-size: 11px; }
.va-node:focus { outline: none; }
.va-node-ring, .va-node-ring-outer { fill: none; visibility: hidden; pointer-events: none; }
.va-node:focus .va-node-ring, .va-node-selected .va-node-ring { visibility: visible; stroke: #ffffff; stroke-width: 2; }
.va-node:focus .va-node-ring-outer, .va-node-selected .va-node-ring-outer { visibility: visible; stroke: var(--va-text); stroke-width: 2; }
.va-drawer { position: absolute; top: 12px; right: 12px; width: 280px; max-height: calc(100% - 24px); overflow: auto; background: var(--va-panel); border: 1px solid var(--va-border); border-radius: 8px; padding: 12px 16px; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12); }
.va-drawer h2 { margin: 0 0 8px; font-size: 16px; }
.va-drawer p { margin: 4px 0; font-size: 13px; color: var(--va-text-soft); overflow-wrap: anywhere; }
.va-drawer-close { margin-top: 8px; padding: 4px 12px; border: 1px solid var(--va-border-strong); border-radius: 6px; background: var(--va-panel); color: var(--va-text); font: inherit; cursor: pointer; }
.va-empty { margin: auto; padding: 32px; text-align: center; color: var(--va-muted); font-size: 15px; }`;

export const GRAPH_SCENE_CSS = `${BASE_CSS}
${SCENE_CSS}`;

export const CONTENT_CSS = `body { height: auto; min-height: 100vh; }
#va-root { height: auto; min-height: 100vh; }
.va-drawer p { white-space: pre-line; }
.va-empty-scene { padding: 32px; text-align: center; color: var(--va-muted); font-size: 15px; }
.va-view { display: flex; flex-direction: column; min-height: 320px; border-top: 1px solid var(--va-border); }
.va-view-head { display: flex; align-items: center; gap: 12px; padding: 8px 16px; background: var(--va-panel); flex-wrap: wrap; }
.va-view-head h2 { margin: 0; font-size: 15px; }
.va-view-head .va-zoom { margin-left: auto; }
.va-view .va-viewport { min-height: 280px; }
.va-view-note { margin: 0 0 8px; padding: 0 16px; font-size: 13px; color: var(--va-muted-strong); }
.va-list-shell { max-width: 960px; margin: 0 auto; padding: 24px 24px 64px; }
.va-list-toolbar { display: flex; align-items: end; gap: 12px; flex-wrap: wrap; padding: 12px 16px; margin-bottom: 16px; background: var(--va-panel); border: 1px solid var(--va-border); border-radius: 10px; }
.va-list-toolbar .va-filter { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 600; color: var(--va-muted-strong); }
.va-list-toolbar .va-filter select, .va-list-toolbar .va-filter input { padding: 6px 8px; border: 1px solid var(--va-border-strong); border-radius: 6px; background: var(--va-panel); font: inherit; font-weight: 400; color: var(--va-text); }
.va-list-toolbar .va-filter-search { flex: 1 1 200px; }
.va-list-toolbar .va-filter-search input { width: 100%; }
.va-list-count { margin: 0 0 16px; font-size: 13px; color: var(--va-muted-strong); }
.va-events { list-style: none; margin: 0; padding: 0; }
.va-event { position: relative; margin: 0 0 16px; padding: 12px 16px 12px 20px; background: var(--va-panel); border: 1px solid var(--va-border); border-radius: 8px; }
.va-event-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
.va-event-date { font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 13px; color: var(--va-muted-strong); }
.va-event h2, .va-event h3 { margin: 0; font-size: 16px; }
.va-badge { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #ffffff; }
.va-event-summary { margin: 4px 0; font-size: 14px; color: var(--va-text-soft); }
.va-event-refs { margin: 6px 0 0; padding-left: 18px; }
.va-event-refs li { margin-bottom: 4px; font-size: 13px; overflow-wrap: anywhere; }
.va-event-refs code { font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 12px; background: var(--va-tint); padding: 1px 5px; border-radius: 4px; }
.va-flow-steps { list-style: none; counter-reset: va-step; margin: 0; padding: 0; }
.va-flow-step { counter-increment: va-step; margin-bottom: 16px; padding: 12px 16px; background: var(--va-panel); border: 1px solid var(--va-border); border-radius: 8px; }
.va-flow-step::before { content: counter(va-step); display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; margin-right: 10px; border-radius: 999px; background: #1d4ed8; color: #ffffff; font-size: 13px; font-weight: 700; }
.va-flow-step h3 { display: inline; margin: 0; font-size: 15px; }
.va-flow-route { margin: 6px 0; font-size: 14px; color: var(--va-text-soft); }
.va-flow-route .va-arrow { color: var(--va-muted); padding: 0 6px; }
.va-flow-transfer { margin: 4px 0; font-size: 13px; color: var(--va-muted-strong); }
.va-flow-transfer code { font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 12px; background: var(--va-tint); padding: 1px 5px; border-radius: 4px; }
.va-chip { display: inline-block; padding: 1px 8px; border-radius: 999px; background: var(--va-tint); font-size: 12px; color: var(--va-muted-strong); }
@media (max-width: 640px) { .va-list-shell { padding: 16px 14px 48px; } }`;
