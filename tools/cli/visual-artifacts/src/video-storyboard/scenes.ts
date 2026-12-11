import { serializeEmbeddedJson } from '../domain/canonical';
import { escapeHtmlAttr, escapeHtmlText } from '../domain/html';
import type {
  CodeStepsSceneData,
  ChartSceneData,
  DiffWalkSceneData,
  DiagramSceneData,
  EndCardSceneData,
  SceneSpec,
  SectionSceneData,
  TerminalSceneData,
  TitleSceneData,
} from './types';

export const VA_SCENE_GLOBAL = '__VA_SCENE';

const KIND_COLORS: Record<string, string> = {
  app: '#2563eb',
  lib: '#047857',
  tool: '#7c3aed',
  infra: '#b45309',
  e2e: '#db2777',
  external: '#64748b',
};

const BASE_CSS = `:root {
  color-scheme: dark;
  --va-bg: #0b1020;
  --va-surface: #121a2f;
  --va-surface-2: #18223c;
  --va-border: #263352;
  --va-text: #e8eef9;
  --va-muted: #93a3c4;
  --va-accent: #4f8dff;
  --va-accent-2: #3fb984;
  --va-warn: #e0a93e;
  --va-err: #e06c75;
}
* { box-sizing: border-box; }
html, body { margin: 0; width: 100%; height: 100%; }
body { background: var(--va-bg); color: var(--va-text); font-family: Noto Sans, system-ui, -apple-system, sans-serif; overflow: hidden; }
#root { position: relative; width: 100%; height: 100%; }
.va-stage { position: absolute; inset: 0; background: radial-gradient(120% 120% at 20% 0%, #101a33 0%, var(--va-bg) 58%); }
.va-center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; padding: 6%; text-align: center; }
.va-kicker { font-size: 22px; font-weight: 600; letter-spacing: 0.22em; text-transform: uppercase; color: var(--va-accent); }
.va-title { margin: 0; font-size: 64px; line-height: 1.12; font-weight: 700; letter-spacing: -0.01em; }
.va-subtitle { margin: 0; font-size: 28px; line-height: 1.4; color: var(--va-muted); max-width: 78%; }
.va-rule { width: 120px; height: 4px; border-radius: 2px; background: linear-gradient(90deg, var(--va-accent), var(--va-accent-2)); }
.va-section-count { font-size: 24px; font-weight: 600; color: var(--va-muted); letter-spacing: 0.14em; }
.va-progress { display: flex; gap: 10px; }
.va-dot { width: 12px; height: 12px; border-radius: 50%; background: var(--va-border); }
.va-dot.va-dot-done { background: var(--va-accent-2); }
.va-dot.va-dot-current { background: var(--va-accent); transform: scale(1.25); }
.va-window { position: absolute; inset: 7% 6% 9%; display: flex; flex-direction: column; border: 1px solid var(--va-border); border-radius: 14px; background: var(--va-surface); overflow: hidden; box-shadow: 0 24px 80px rgba(2, 6, 18, 0.55); }
.va-window-head { display: flex; align-items: center; gap: 10px; padding: 14px 18px; border-bottom: 1px solid var(--va-border); background: var(--va-surface-2); }
.va-window-dot { width: 11px; height: 11px; border-radius: 50%; background: var(--va-border); }
.va-window-file { margin-left: 8px; font-size: 18px; color: var(--va-text); font-family: DejaVu Sans Mono, ui-monospace, SFMono-Regular, Menlo, monospace; }
.va-window-lang { margin-left: auto; font-size: 14px; font-weight: 600; color: var(--va-muted); border: 1px solid var(--va-border); border-radius: 6px; padding: 2px 8px; }
.va-window-body { position: relative; flex: 1; }
.va-code { position: absolute; inset: 0; margin: 0; padding: 20px 24px; font-family: DejaVu Sans Mono, ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 19px; line-height: 1.55; white-space: pre; color: #c9d6ee; }
.va-code .ln { display: block; }
.va-code .ln.hl { background: rgba(79, 141, 255, 0.16); box-shadow: inset 3px 0 0 var(--va-accent); color: var(--va-text); }
.va-code .ln.del { background: rgba(224, 108, 117, 0.13); box-shadow: inset 3px 0 0 var(--va-err); color: #f1b9bd; }
.va-code .ln.add { background: rgba(63, 185, 132, 0.13); box-shadow: inset 3px 0 0 var(--va-accent-2); color: #b8ecd2; }
.va-step-caption { position: absolute; left: 0; right: 0; bottom: 0; padding: 12px 24px; font-size: 18px; color: var(--va-muted); border-top: 1px solid var(--va-border); background: rgba(11, 16, 32, 0.72); }
.va-term { position: absolute; inset: 9% 8%; display: flex; flex-direction: column; border: 1px solid var(--va-border); border-radius: 14px; background: #0a0f1e; box-shadow: 0 24px 80px rgba(2, 6, 18, 0.55); }
.va-term-head { display: flex; align-items: center; gap: 10px; padding: 14px 18px; border-bottom: 1px solid var(--va-border); background: var(--va-surface-2); border-radius: 14px 14px 0 0; }
.va-term-body { flex: 1; padding: 20px 24px; font-family: DejaVu Sans Mono, ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 20px; line-height: 1.7; }
.va-termline { display: flex; gap: 12px; white-space: pre-wrap; }
.va-termline .va-prompt { color: var(--va-accent-2); font-weight: 700; }
.va-termline.kind-cmd .va-termtext { color: var(--va-text); }
.va-termline.kind-out .va-termtext { color: #aebcd9; }
.va-termline.kind-ok .va-termtext { color: var(--va-accent-2); }
.va-termline.kind-err .va-termtext { color: var(--va-err); }
.va-diagram { position: absolute; inset: 6%; display: flex; flex-direction: column; }
.va-diagram-title { margin: 0 0 12px; font-size: 30px; font-weight: 700; }
.va-diagram-svg { flex: 1; width: 100%; min-height: 0; }
.va-diagram-svg .va-boundary-rect { fill: rgba(18, 26, 47, 0.6); stroke: var(--va-border); stroke-width: 2; rx: 12; }
.va-diagram-svg .va-boundary-label { fill: var(--va-muted); font-size: 20px; font-weight: 600; font-family: Noto Sans, system-ui, sans-serif; }
.va-diagram-svg .va-edge { fill: none; stroke: #67789c; stroke-width: 2; }
.va-diagram-svg .va-edge-async { stroke-dasharray: 9 6; }
.va-diagram-svg .va-edge-control { stroke-dasharray: 2 5; stroke-linecap: round; }
.va-diagram-svg .va-edge-emphasis { stroke: var(--va-accent); stroke-width: 3; }
.va-diagram-svg .va-node rect { rx: 9; stroke: rgba(255, 255, 255, 0.18); stroke-width: 1; }
.va-diagram-svg .va-node-label { fill: #ffffff; font-size: 16px; font-weight: 600; font-family: Noto Sans, system-ui, sans-serif; text-anchor: middle; pointer-events: none; }
.va-diagram-svg .va-node { transform-box: fill-box; transform-origin: center; }
.va-diagram-svg .va-boundary, .va-diagram-svg .va-edge, .va-diagram-svg .va-node { transform-box: fill-box; transform-origin: center; }
.va-diagram-svg .va-node-rect-focus { stroke: var(--va-accent); stroke-width: 3; }
.va-legend { display: flex; gap: 18px; padding-top: 12px; flex-wrap: wrap; }
.va-legend-item { display: inline-flex; align-items: center; gap: 8px; font-size: 16px; color: var(--va-muted); }
.va-legend-swatch { width: 14px; height: 14px; border-radius: 4px; }
.va-chart { position: absolute; inset: 10% 9%; display: flex; flex-direction: column; }
.va-chart-title { margin: 0 0 8px; font-size: 30px; font-weight: 700; }
.va-chart-unit { margin: 0 0 20px; font-size: 18px; color: var(--va-muted); }
.va-bars { flex: 1; display: flex; flex-direction: column; justify-content: space-evenly; }
.va-bar-row { display: grid; grid-template-columns: 220px 1fr 130px; align-items: center; gap: 18px; }
.va-bar-label { font-size: 20px; color: var(--va-text); text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.va-bar-track { height: 30px; border-radius: 8px; background: rgba(38, 51, 82, 0.5); overflow: hidden; }
.va-bar-fill { height: 100%; border-radius: 8px; background: linear-gradient(90deg, var(--va-accent), #7aa7ff); transform-origin: left center; }
.va-bar-fill.va-bar-emphasis { background: linear-gradient(90deg, var(--va-accent-2), #6fd7ab); }
.va-bar-value { font-size: 20px; font-weight: 600; color: var(--va-text); font-variant-numeric: tabular-nums; }
.va-line-svg { flex: 1; width: 100%; min-height: 0; }
.va-line-svg .va-line-path { fill: none; stroke: var(--va-accent); stroke-width: 3.5; stroke-linecap: round; stroke-linejoin: round; }
.va-line-svg .va-line-dot { fill: var(--va-accent); }
.va-line-svg .va-line-dot.va-line-dot-emphasis { fill: var(--va-accent-2); }
.va-line-svg .va-line-label { fill: var(--va-muted); font-size: 17px; font-family: Noto Sans, system-ui, sans-serif; text-anchor: middle; }
.va-line-svg .va-line-value { fill: var(--va-text); font-size: 18px; font-weight: 600; font-family: Noto Sans, system-ui, sans-serif; text-anchor: middle; }
.va-stat { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; }
.va-stat-value { font-size: 128px; font-weight: 750; letter-spacing: -0.02em; color: var(--va-text); font-variant-numeric: tabular-nums; }
.va-stat-value.va-stat-emphasis { color: var(--va-accent-2); }
.va-stat-label { font-size: 26px; color: var(--va-muted); }
.va-url { font-size: 26px; font-weight: 600; color: var(--va-accent); letter-spacing: 0.02em; }`;

const RUNTIME_JS = `(function () {
  'use strict';
  var scene = window.${VA_SCENE_GLOBAL};
  function formatNumber(value) {
    return Number.isInteger(value)
      ? value.toLocaleString('en-US')
      : value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  function apply(tl, steps) {
    steps.forEach(function (step) {
      var at = step.at;
      var dur = Math.max(step.dur, 0.001);
      if (step.verb === 'show') {
        tl.fromTo(step.sel, {
          opacity: 0,
          x: step.dx || 0,
          y: step.dy || 0,
          scale: step.scale || 1
        }, {
          opacity: 1,
          x: 0,
          y: 0,
          scale: 1,
          duration: dur,
          ease: 'power2.out'
        }, at);
      } else if (step.verb === 'hide') {
        tl.to(step.sel, { opacity: 0, duration: dur, ease: 'power1.in' }, at);
      } else if (step.verb === 'grow') {
        if (step.axis === 'x') {
          tl.fromTo(step.sel, { scaleX: 0 }, { scaleX: 1, duration: dur, ease: 'power2.out' }, at);
        } else {
          tl.fromTo(step.sel, { scaleY: 0 }, { scaleY: 1, duration: dur, ease: 'power2.out' }, at);
        }
      } else if (step.verb === 'draw') {
        var shapes = document.querySelectorAll(step.sel);
        shapes.forEach(function (shape) {
          var len = 100;
          if (typeof shape.getTotalLength === 'function') {
            len = Math.max(shape.getTotalLength(), 1);
          }
          tl.fromTo(shape, {
            strokeDasharray: len,
            strokeDashoffset: len
          }, {
            strokeDashoffset: 0,
            duration: dur,
            ease: 'power1.inOut'
          }, at);
        });
      } else if (step.verb === 'swap') {
        tl.to(step.sel, { opacity: 0, duration: dur * 0.45, ease: 'power1.in' }, at);
        tl.fromTo(step.toSel, { opacity: 0 }, { opacity: 1, duration: dur * 0.55, ease: 'power1.out' }, at + dur * 0.45);
      } else if (step.verb === 'count') {
        var counter = { v: step.from };
        tl.to(counter, {
          v: step.to,
          duration: dur,
          ease: 'power1.out',
          onUpdate: function () {
            document.querySelectorAll(step.sel).forEach(function (el) {
              el.textContent = formatNumber(counter.v);
            });
          }
        }, at);
      } else if (step.verb === 'pulse') {
        tl.to(step.sel, {
          scale: 1.07,
          duration: dur * 0.5,
          ease: 'sine.inOut',
          yoyo: true,
          repeat: 1
        }, at);
      }
    });
  }
  function build() {
    var tl = gsap.timeline({ paused: true });
    apply(tl, scene.track || []);
    tl.set({}, {}, scene.duration);
    var register = function () {
      (window.__timelines = window.__timelines || {})[scene.id] = tl;
    };
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(register);
    } else {
      register();
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', build);
  } else {
    build();
  }
})();`;

export interface TrackStep {
  readonly verb: 'show' | 'hide' | 'grow' | 'draw' | 'swap' | 'count' | 'pulse';
  readonly sel: string;
  readonly at: number;
  readonly dur: number;
  readonly dx?: number;
  readonly dy?: number;
  readonly scale?: number;
  readonly axis?: 'x' | 'y';
  readonly toSel?: string;
  readonly from?: number;
  readonly to?: number;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function segment(
  count: number,
  total: number,
  lead: number,
  tail: number,
): number {
  return Math.max((total - lead - tail) / count, 0.05);
}

function codeLines(
  lines: readonly string[],
  kind: 'plain' | 'del' | 'add',
  highlight?: readonly number[],
): string {
  return lines
    .map((line, index) => {
      const cls =
        kind === 'plain' && highlight?.includes(index)
          ? 'ln hl'
          : kind === 'del'
            ? 'ln del'
            : kind === 'add'
              ? 'ln add'
              : 'ln';
      return `<span class="${cls}">${escapeHtmlText(line) || ' '}</span>`;
    })
    .join('');
}

function titleTrack(data: TitleSceneData): TrackStep[] {
  const steps: TrackStep[] = [];
  if (data.kicker !== undefined) {
    steps.push({ verb: 'show', sel: '.va-kicker', at: 0.15, dur: 0.5, dy: 16 });
  }
  steps.push({
    verb: 'show',
    sel: '.va-title',
    at: 0.35,
    dur: 0.75,
    dy: 22,
    scale: 0.975,
  });
  if (data.subtitle !== undefined) {
    steps.push({
      verb: 'show',
      sel: '.va-subtitle',
      at: 0.85,
      dur: 0.65,
      dy: 14,
    });
    steps.push({
      verb: 'grow',
      sel: '.va-rule',
      at: 0.75,
      dur: 0.55,
      axis: 'x',
    });
  } else {
    steps.push({
      verb: 'grow',
      sel: '.va-rule',
      at: 0.65,
      dur: 0.55,
      axis: 'x',
    });
  }
  return steps;
}

function titleBody(data: TitleSceneData): string {
  return `<div class="va-center">
  ${data.kicker === undefined ? '' : `<div class="va-kicker">${escapeHtmlText(data.kicker)}</div>`}
  <h1 class="va-title">${escapeHtmlText(data.title)}</h1>
  <div class="va-rule"></div>
  ${data.subtitle === undefined ? '' : `<p class="va-subtitle">${escapeHtmlText(data.subtitle)}</p>`}
</div>`;
}

function sectionTrack(data: SectionSceneData): TrackStep[] {
  const steps: TrackStep[] = [
    { verb: 'show', sel: '.va-section-count', at: 0.15, dur: 0.5, dy: 12 },
    { verb: 'show', sel: '.va-title', at: 0.35, dur: 0.7, dy: 18 },
  ];
  const dots =
    data.total === undefined || data.total < 1 || data.total > 12
      ? 0
      : data.total;
  for (let i = 0; i < dots; i += 1) {
    steps.push({
      verb: 'show',
      sel: `.va-dot-${i}`,
      at: round(0.6 + i * 0.08),
      dur: 0.3,
      scale: 0.4,
    });
  }
  return steps;
}

function sectionBody(data: SectionSceneData): string {
  const count =
    data.index === undefined || data.total === undefined
      ? ''
      : `<div class="va-section-count">${String(data.index).padStart(2, '0')} / ${String(data.total).padStart(2, '0')}</div>`;
  let dots = '';
  if (data.total !== undefined && data.total >= 1 && data.total <= 12) {
    const spans: string[] = [];
    for (let i = 0; i < data.total; i += 1) {
      const state =
        data.index !== undefined && i + 1 === data.index
          ? ' va-dot-current'
          : data.index !== undefined && i + 1 < data.index
            ? ' va-dot-done'
            : '';
      spans.push(`<span class="va-dot va-dot-${i}${state}"></span>`);
    }
    dots = `<div class="va-progress">${spans.join('')}</div>`;
  }
  return `<div class="va-center">
  ${count}
  <h1 class="va-title">${escapeHtmlText(data.label)}</h1>
  <div class="va-rule"></div>
  ${dots}
</div>`;
}

function codeWindowHead(file: string, language?: string): string {
  return `<div class="va-window-head">
  <span class="va-window-dot"></span><span class="va-window-dot"></span><span class="va-window-dot"></span>
  <span class="va-window-file">${escapeHtmlText(file)}</span>
  ${language === undefined ? '' : `<span class="va-window-lang">${escapeHtmlText(language)}</span>`}
</div>`;
}

function codeStepsTrack(
  data: CodeStepsSceneData,
  duration: number,
): TrackStep[] {
  const steps: TrackStep[] = [];
  const seg = segment(data.steps.length, duration, 0.4, 0.3);
  data.steps.forEach((step, index) => {
    const at = round(0.2 + index * seg);
    if (index > 0) {
      steps.push({
        verb: 'hide',
        sel: `.va-step-${index - 1}`,
        at,
        dur: round(seg * 0.25),
      });
      steps.push({
        verb: 'show',
        sel: `.va-step-${index}`,
        at: round(at + seg * 0.25),
        dur: round(seg * 0.4),
        dy: 10,
      });
    } else {
      steps.push({
        verb: 'show',
        sel: `.va-step-${index}`,
        at,
        dur: round(seg * 0.4),
        dy: 10,
      });
    }
  });
  return steps;
}

function codeStepsBody(data: CodeStepsSceneData): string {
  const panels = data.steps
    .map((step, index) => {
      const caption =
        step.caption === undefined
          ? ''
          : `<div class="va-step-caption">${escapeHtmlText(step.caption)}</div>`;
      return `<pre class="va-code va-step va-step-${index}"><code>${codeLines(step.lines, 'plain', step.highlight)}</code></pre>
${caption}`;
    })
    .join('\n');
  return `<div class="va-window">
  ${codeWindowHead(data.file, data.language)}
  <div class="va-window-body">${panels}</div>
</div>`;
}

function diffWalkTrack(data: DiffWalkSceneData, duration: number): TrackStep[] {
  const steps: TrackStep[] = [];
  const seg = segment(data.hunks.length, duration, 0.4, 0.3);
  data.hunks.forEach((hunk, index) => {
    const at = round(0.2 + index * seg);
    steps.push({
      verb: 'show',
      sel: `.va-hunk-${index}-before`,
      at,
      dur: round(seg * 0.3),
      dy: 10,
    });
    steps.push({
      verb: 'swap',
      sel: `.va-hunk-${index}-before`,
      toSel: `.va-hunk-${index}-after`,
      at: round(at + seg * 0.45),
      dur: round(seg * 0.4),
    });
  });
  return steps;
}

function diffWalkBody(data: DiffWalkSceneData): string {
  const panels = data.hunks
    .map(
      (
        hunk,
        index,
      ) => `<pre class="va-code va-hunk-${index}-before"><code>${codeLines(hunk.before, 'del')}</code></pre>
<pre class="va-code va-hunk-${index}-after"><code>${codeLines(hunk.after, 'add', hunk.highlight)}</code></pre>`,
    )
    .join('\n');
  return `<div class="va-window">
  ${codeWindowHead(data.file, data.language)}
  <div class="va-window-body">${panels}</div>
</div>`;
}

function terminalTrack(data: TerminalSceneData, duration: number): TrackStep[] {
  const steps: TrackStep[] = [];
  const seg = Math.min(segment(data.lines.length, duration, 0.6, 0.4), 0.55);
  data.lines.forEach((line, index) => {
    steps.push({
      verb: 'show',
      sel: `.va-termline-${index}`,
      at: round(0.3 + index * seg),
      dur: 0.3,
      dy: 8,
    });
  });
  return steps;
}

function terminalBody(data: TerminalSceneData): string {
  const lines = data.lines
    .map(
      (line, index) =>
        `<div class="va-termline va-termline-${index} kind-${line.kind}">${line.kind === 'cmd' ? `<span class="va-prompt">${escapeHtmlText(data.prompt ?? '$')}</span>` : ''}<span class="va-termtext">${escapeHtmlText(line.text)}</span></div>`,
    )
    .join('\n');
  return `<div class="va-term">
  <div class="va-term-head">
    <span class="va-window-dot"></span><span class="va-window-dot"></span><span class="va-window-dot"></span>
  </div>
  <div class="va-term-body">${lines}</div>
</div>`;
}

function edgeEndpoints(
  nodes: Map<string, { x: number; y: number; w: number; h: number }>,
  from: string,
  to: string,
): { x1: number; y1: number; x2: number; y2: number } | undefined {
  const a = nodes.get(from);
  const b = nodes.get(to);
  if (a === undefined || b === undefined) {
    return undefined;
  }
  const acx = a.x + a.w / 2;
  const acy = a.y + a.h / 2;
  const bcx = b.x + b.w / 2;
  const bcy = b.y + b.h / 2;
  const dx = bcx - acx;
  const dy = bcy - acy;
  const tA = intersectRatio(a, dx, dy);
  const tB = intersectRatio(b, -dx, -dy);
  return {
    x1: round(acx + dx * tA),
    y1: round(acy + dy * tA),
    x2: round(bcx - dx * tB),
    y2: round(bcy - dy * tB),
  };
}

function intersectRatio(
  rect: { w: number; h: number },
  dx: number,
  dy: number,
): number {
  const halfW = rect.w / 2;
  const halfH = rect.h / 2;
  if (dx === 0 && dy === 0) {
    return 0;
  }
  const tx = dx === 0 ? Number.POSITIVE_INFINITY : halfW / Math.abs(dx);
  const ty = dy === 0 ? Number.POSITIVE_INFINITY : halfH / Math.abs(dy);
  return Math.min(tx, ty);
}

function diagramTrack(spec: SceneSpec, data: DiagramSceneData): TrackStep[] {
  const steps: TrackStep[] = [];
  const geometry = spec.geometry;
  if (geometry === undefined) {
    return steps;
  }
  let at = 0.2;
  geometry.boundaries.forEach((boundary, index) => {
    steps.push({
      verb: 'draw',
      sel: `.va-boundary-${index}-rect`,
      at: round(at),
      dur: 0.5,
    });
    steps.push({
      verb: 'show',
      sel: `.va-boundary-${index}-label`,
      at: round(at + 0.2),
      dur: 0.3,
    });
    at += 0.12;
  });
  const groups = [...new Set(geometry.nodes.map((node) => node.group))];
  const nodeAt = round(at + 0.2);
  groups.forEach((group, index) => {
    steps.push({
      verb: 'show',
      sel: `.va-node-g-${index} .va-node`,
      at: round(nodeAt + index * 0.22),
      dur: 0.45,
      dy: 10,
      scale: 0.94,
    });
  });
  const edgeAt = round(nodeAt + groups.length * 0.22 + 0.15);
  geometry.edges.forEach((edge, index) => {
    steps.push({
      verb: 'draw',
      sel: `.va-edge-${index}`,
      at: round(edgeAt + index * 0.07),
      dur: 0.5,
    });
  });
  const focus = data.focus ?? [];
  focus.forEach((id, index) => {
    steps.push({
      verb: 'pulse',
      sel: `.va-node-${cssEscape(id)}`,
      at: round(edgeAt + 0.5 + index * 0.35),
      dur: 0.45,
    });
  });
  return steps;
}

function cssEscape(value: string): string {
  return value.replaceAll(
    /[^a-zA-Z0-9_-]/g,
    (char) => `x${char.charCodeAt(0).toString(16)}`,
  );
}

function diagramBody(spec: SceneSpec, data: DiagramSceneData): string {
  const geometry = spec.geometry;
  if (geometry === undefined) {
    return '<div class="va-center"><p class="va-subtitle">Diagram layout is unavailable.</p></div>';
  }
  const nodeIndexByGroup = new Map<string, number>();
  geometry.nodes.forEach((node) => {
    if (!nodeIndexByGroup.has(node.group)) {
      nodeIndexByGroup.set(node.group, nodeIndexByGroup.size);
    }
  });
  const rectById = new Map(
    geometry.nodes.map((node) => [
      node.id,
      { x: node.x, y: node.y, w: node.w, h: node.h } as const,
    ]),
  );
  const boundaries = geometry.boundaries
    .map(
      (boundary, index) => `<g class="va-boundary va-boundary-${index}">
  <rect class="va-boundary-rect va-boundary-${index}-rect" x="${boundary.x}" y="${boundary.y}" width="${boundary.w}" height="${boundary.h}" rx="12"></rect>
  <text class="va-boundary-label va-boundary-${index}-label" x="${boundary.x + 18}" y="${boundary.y + 26}">${escapeHtmlText(boundary.label)}</text>
</g>`,
    )
    .join('\n');
  const edges = geometry.edges
    .map((edge, index) => {
      const ends = edgeEndpoints(rectById, edge.from, edge.to);
      if (ends === undefined) {
        return '';
      }
      const variant =
        edge.variant === undefined ? '' : ` va-edge-${edge.variant}`;
      return `<line class="va-edge va-edge-${index}${variant}" x1="${ends.x1}" y1="${ends.y1}" x2="${ends.x2}" y2="${ends.y2}"></line>`;
    })
    .join('\n');
  const nodes = geometry.nodes
    .map((node) => {
      const groupIndex = nodeIndexByGroup.get(node.group) ?? 0;
      const fill = KIND_COLORS[node.kind] ?? KIND_COLORS.external;
      const focus = (data.focus ?? []).includes(node.id);
      return `<g class="va-node-g-${groupIndex}">
  <g class="va-node va-node-${cssEscape(node.id)}">
    <rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="9" fill="${fill}"${focus ? ' class="va-node-rect-focus"' : ''}></rect>
    <text class="va-node-label" x="${node.x + node.w / 2}" y="${node.y + node.h / 2 + 6}">${escapeHtmlText(node.label)}</text>
  </g>
</g>`;
    })
    .join('\n');
  const legendKinds = [...new Set(geometry.nodes.map((node) => node.kind))];
  const legend = legendKinds
    .map(
      (kind) =>
        `<span class="va-legend-item"><span class="va-legend-swatch" style="background:${KIND_COLORS[kind] ?? KIND_COLORS.external}"></span>${escapeHtmlText(kind)}</span>`,
    )
    .join('');
  return `<div class="va-diagram">
  <h2 class="va-diagram-title">${escapeHtmlText(data.payload.title)}</h2>
  <svg class="va-diagram-svg" viewBox="0 0 ${geometry.width} ${geometry.height}" preserveAspectRatio="xMidYMid meet">
    ${boundaries}
    ${edges}
    ${nodes}
  </svg>
  <div class="va-legend">${legend}</div>
</div>`;
}

function chartTrack(data: ChartSceneData, duration: number): TrackStep[] {
  const steps: TrackStep[] = [];
  const count = data.series.length;
  if (data.kind === 'bar') {
    const seg = segment(count, duration, 0.6, 0.3);
    data.series.forEach((entry, index) => {
      steps.push({
        verb: 'grow',
        sel: `.va-bar-fill-${index}`,
        at: round(0.4 + index * seg),
        dur: round(Math.min(seg * 0.75, 0.7)),
        axis: 'x',
      });
      steps.push({
        verb: 'count',
        sel: `.va-bar-value-${index}`,
        at: round(0.4 + index * seg),
        dur: round(Math.min(seg * 0.75, 0.7)),
        from: 0,
        to: entry.value,
      });
    });
  } else if (data.kind === 'line') {
    steps.push({
      verb: 'draw',
      sel: '.va-line-path',
      at: 0.35,
      dur: round(Math.min(duration - 1.2, 1.6)),
    });
    data.series.forEach((entry, index) => {
      steps.push({
        verb: 'show',
        sel: `.va-line-dot-${index}`,
        at: round(0.35 + ((index + 1) / count) * Math.min(duration - 1.2, 1.6)),
        dur: 0.25,
        scale: 0.3,
      });
    });
  } else {
    const emphasis = data.emphasis === undefined ? 0 : data.emphasis;
    steps.push({
      verb: 'count',
      sel: '.va-stat-value',
      at: 0.3,
      dur: round(Math.min(duration - 0.8, 1.4)),
      from: 0,
      to: data.series[emphasis]?.value ?? 0,
    });
    steps.push({
      verb: 'show',
      sel: '.va-stat-label',
      at: 0.5,
      dur: 0.5,
      dy: 10,
    });
  }
  return steps;
}

function chartBody(spec: SceneSpec, data: ChartSceneData): string {
  const emphasis = data.emphasis === undefined ? -1 : data.emphasis;
  if (data.kind === 'bar') {
    const max = Math.max(...data.series.map((entry) => entry.value), 1);
    const rows = data.series
      .map((entry, index) => {
        const pct =
          entry.value === 0
            ? 0
            : round(Math.max((entry.value / max) * 100, 1.5));
        return `<div class="va-bar-row">
  <div class="va-bar-label">${escapeHtmlText(entry.label)}</div>
  <div class="va-bar-track"><div class="va-bar-fill${index === emphasis ? ' va-bar-emphasis' : ''} va-bar-fill-${index}" style="width:${pct}%"></div></div>
  <div class="va-bar-value va-bar-value-${index}">0</div>
</div>`;
      })
      .join('\n');
    return `<div class="va-chart">
  <h2 class="va-chart-title">${escapeHtmlText(titleOf(spec))}</h2>
  ${data.unit === undefined ? '' : `<p class="va-chart-unit">${escapeHtmlText(data.unit)}</p>`}
  <div class="va-bars">${rows}</div>
</div>`;
  }
  if (data.kind === 'line') {
    const width = 1000;
    const height = 520;
    const values = data.series.map((entry) => entry.value);
    const min = Math.min(...values, 0);
    const max = Math.max(...values, 1);
    const px = (index: number): number =>
      round(70 + (index / Math.max(data.series.length - 1, 1)) * (width - 140));
    const py = (value: number): number =>
      round(height - 70 - ((value - min) / (max - min || 1)) * (height - 120));
    const points = data.series.map(
      (entry, index) => `${px(index)},${py(entry.value)}`,
    );
    const dots = data.series
      .map(
        (entry, index) =>
          `<circle class="va-line-dot va-line-dot-${index}${index === emphasis ? ' va-line-dot-emphasis' : ''}" cx="${px(index)}" cy="${py(entry.value)}" r="7"></circle>`,
      )
      .join('\n');
    const labels = data.series
      .map(
        (entry, index) =>
          `<text class="va-line-label" x="${px(index)}" y="${height - 30}">${escapeHtmlText(entry.label)}</text>`,
      )
      .join('\n');
    return `<div class="va-chart">
  <h2 class="va-chart-title">${escapeHtmlText(titleOf(spec))}</h2>
  ${data.unit === undefined ? '' : `<p class="va-chart-unit">${escapeHtmlText(data.unit)}</p>`}
  <svg class="va-line-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet">
    <polyline class="va-line-path" points="${points.join(' ')}"></polyline>
    ${dots}
    ${labels}
  </svg>
</div>`;
  }
  const statEntry =
    data.series[emphasis === -1 ? 0 : emphasis] ?? data.series[0];
  return `<div class="va-chart">
  <div class="va-stat">
    <div class="va-stat-value${emphasis >= 0 ? ' va-stat-emphasis' : ''}">0</div>
    <div class="va-stat-label">${escapeHtmlText(statEntry?.label ?? titleOf(spec))}</div>
  </div>
</div>`;
}

function titleOf(spec: SceneSpec): string {
  const title = spec.data.title;
  return typeof title === 'string' ? title : '';
}

function endCardTrack(data: EndCardSceneData): TrackStep[] {
  const steps: TrackStep[] = [
    { verb: 'show', sel: '.va-title', at: 0.2, dur: 0.7, dy: 18, scale: 0.975 },
    { verb: 'grow', sel: '.va-rule', at: 0.6, dur: 0.5, axis: 'x' },
  ];
  const lines = data.lines ?? [];
  lines.forEach((_, index) => {
    steps.push({
      verb: 'show',
      sel: `.va-endline-${index}`,
      at: round(0.8 + index * 0.25),
      dur: 0.45,
      dy: 10,
    });
  });
  if (data.url !== undefined) {
    steps.push({
      verb: 'show',
      sel: '.va-url',
      at: round(0.9 + lines.length * 0.25),
      dur: 0.5,
      dy: 10,
    });
  }
  return steps;
}

function endCardBody(data: EndCardSceneData): string {
  const lines = (data.lines ?? [])
    .map(
      (line, index) =>
        `<p class="va-subtitle va-endline-${index}">${escapeHtmlText(line)}</p>`,
    )
    .join('\n');
  return `<div class="va-center">
  <h1 class="va-title">${escapeHtmlText(data.title)}</h1>
  <div class="va-rule"></div>
  ${lines}
  ${data.url === undefined ? '' : `<div class="va-url">${escapeHtmlText(data.url)}</div>`}
</div>`;
}

function trackOf(spec: SceneSpec): TrackStep[] {
  const data = spec.data;
  switch (spec.template) {
    case 'title':
      return titleTrack(data as unknown as TitleSceneData);
    case 'section':
      return sectionTrack(data as unknown as SectionSceneData);
    case 'code-steps':
      return codeStepsTrack(
        data as unknown as CodeStepsSceneData,
        spec.duration,
      );
    case 'diff-walk':
      return diffWalkTrack(data as unknown as DiffWalkSceneData, spec.duration);
    case 'terminal':
      return terminalTrack(data as unknown as TerminalSceneData, spec.duration);
    case 'diagram':
      return diagramTrack(spec, data as unknown as DiagramSceneData);
    case 'chart':
      return chartTrack(data as unknown as ChartSceneData, spec.duration);
    case 'end-card':
      return endCardTrack(data as unknown as EndCardSceneData);
    default:
      return [];
  }
}

function bodyOf(spec: SceneSpec): string {
  const data = spec.data;
  switch (spec.template) {
    case 'title':
      return titleBody(data as unknown as TitleSceneData);
    case 'section':
      return sectionBody(data as unknown as SectionSceneData);
    case 'code-steps':
      return codeStepsBody(data as unknown as CodeStepsSceneData);
    case 'diff-walk':
      return diffWalkBody(data as unknown as DiffWalkSceneData);
    case 'terminal':
      return terminalBody(data as unknown as TerminalSceneData);
    case 'diagram':
      return diagramBody(spec, data as unknown as DiagramSceneData);
    case 'chart':
      return chartBody(spec, data as unknown as ChartSceneData);
    case 'end-card':
      return endCardBody(data as unknown as EndCardSceneData);
    default:
      return '<div class="va-center"><p class="va-subtitle">Unsupported template.</p></div>';
  }
}

export interface SceneDocumentInput {
  readonly spec: SceneSpec;
  readonly fps: number;
  readonly gsapSource: string;
}

export function renderSceneDocument(input: SceneDocumentInput): string {
  const { spec, fps, gsapSource } = input;
  const sceneData = {
    id: spec.id,
    template: spec.template,
    duration: spec.duration,
    fps,
    track: trackOf(spec),
  };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtmlText(spec.id)}</title>
<style>${BASE_CSS}</style>
</head>
<body>
<div id="root" data-composition-id="${escapeHtmlAttr(spec.id)}" data-start="0" data-duration="${spec.duration}" data-width="${spec.width}" data-height="${spec.height}" data-fps="${fps}">
<div class="va-stage">
${bodyOf(spec)}
</div>
</div>
<script>${gsapSource}</script>
<script>window.${VA_SCENE_GLOBAL} = ${serializeEmbeddedJson(sceneData)};</script>
<script>${RUNTIME_JS}</script>
</body>
</html>
`;
}

export interface CaptionClipInput {
  readonly text: string;
  readonly startFrame: number;
  readonly durationFrames: number;
  readonly fps: number;
  readonly trackIndex: number;
}

export function renderCaptionClip(input: CaptionClipInput): string {
  const startS = round(input.startFrame / input.fps);
  const durationS = round(input.durationFrames / input.fps);
  return `<div class="va-caption-clip clip" data-start="${startS}" data-duration="${durationS}" data-track-index="${input.trackIndex}"><div class="va-caption">${escapeHtmlText(input.text)}</div></div>`;
}

export interface AudioClipInput {
  readonly src: string;
  readonly startFrame: number;
  readonly durationFrames: number;
  readonly fps: number;
  readonly volume: number;
  readonly fadeInS: number;
  readonly fadeOutS: number;
  readonly trackIndex: number;
}

export function renderAudioClip(input: AudioClipInput): string {
  const startS = round(input.startFrame / input.fps);
  const durationS = round(input.durationFrames / input.fps);
  const attrs = [
    `class="clip"`,
    `data-start="${startS}"`,
    `data-duration="${durationS}"`,
    `data-track-index="${input.trackIndex}"`,
    `data-volume="${round(input.volume)}"`,
  ];
  if (input.fadeInS > 0) {
    attrs.push(`data-fade-in="${round(input.fadeInS)}"`);
  }
  if (input.fadeOutS > 0) {
    attrs.push(`data-fade-out="${round(input.fadeOutS)}"`);
  }
  return `<audio ${attrs.join(' ')} src="${escapeHtmlAttr(input.src)}"></audio>`;
}

export interface MountInput {
  readonly fileName: string;
  readonly compositionId: string;
  readonly trackIndex: number;
  readonly startFrame: number;
  readonly durationFrames: number;
  readonly fps: number;
}

export function renderMount(input: MountInput): string {
  const startS = round(input.startFrame / input.fps);
  const durationS = round(input.durationFrames / input.fps);
  return `<div class="va-mount" data-composition-src="compositions/${escapeHtmlAttr(input.fileName)}" data-composition-id="${escapeHtmlAttr(input.compositionId)}" data-start="${startS}" data-duration="${durationS}" data-track-index="${input.trackIndex}"></div>`;
}

export interface HostDocumentInput {
  readonly compositionId: string;
  readonly title: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly durationS: number;
  readonly mounts: readonly string[];
  readonly captions: readonly string[];
  readonly audio: readonly string[];
}

const HOST_CSS = `html, body { margin: 0; width: 100%; height: 100%; background: #000; overflow: hidden; }
#root { position: relative; width: 100%; height: 100%; }
.va-mount { position: absolute; inset: 0; }
.va-mount iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
audio { display: none; }
.va-caption-clip { position: absolute; left: 6%; right: 6%; bottom: 5%; display: flex; justify-content: center; pointer-events: none; }
.va-caption { background: rgba(8, 12, 24, 0.8); border: 1px solid rgba(255, 255, 255, 0.16); color: #f2f6ff; font: 500 30px/1.35 system-ui, -apple-system, sans-serif; padding: 12px 22px; border-radius: 10px; text-align: center; max-width: 100%; }`;

export function renderHostDocument(input: HostDocumentInput): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtmlText(input.title)}</title>
<style>${HOST_CSS}</style>
</head>
<body data-no-timeline>
<div id="root" data-composition-id="${escapeHtmlAttr(input.compositionId)}" data-start="0" data-duration="${input.durationS}" data-width="${input.width}" data-height="${input.height}" data-fps="${input.fps}">
${input.mounts.join('\n')}
${input.captions.join('\n')}
${input.audio.join('\n')}
</div>
</body>
</html>
`;
}
