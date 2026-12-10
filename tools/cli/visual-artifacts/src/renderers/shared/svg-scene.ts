import { escapeHtmlAttr, escapeHtmlText } from '../../domain/html';
import { nodeFillFor } from './theme';

const NODE_HEIGHT = 40;
const NODE_HEIGHT_SUBLABEL = 56;
const NODE_WIDTH_MIN = 120;
const NODE_WIDTH_MAX = 320;
const NODE_WIDTH_PER_CHAR = 7;
const NODE_WIDTH_BASE = 48;

export interface SceneNodeInput {
  readonly id: string;
  readonly label: string;
  readonly kind: string;
  readonly sublabel?: string;
  readonly badge?: string;
  readonly description?: string;
  readonly group?: string;
  readonly meta?: readonly (readonly [string, string])[];
}

export interface SceneNode extends SceneNodeInput {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type SceneEdgeVariant = 'emphasis' | 'async' | 'control' | 'implicit';

export interface SceneEdge {
  readonly id?: string;
  readonly from: string;
  readonly to: string;
  readonly label?: string;
  readonly variant?: SceneEdgeVariant;
}

export interface SceneBoundary {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface SceneSpec {
  readonly id: string;
  readonly ariaLabel: string;
  readonly nodes: readonly SceneNode[];
  readonly edges: readonly SceneEdge[];
  readonly boundaries?: readonly SceneBoundary[];
}

export function nodeBoxSize(
  label: string,
  sublabel?: string,
): { width: number; height: number } {
  const textLength = Math.max(label.length, sublabel?.length ?? 0);
  return {
    width: Math.min(
      NODE_WIDTH_MAX,
      Math.max(
        NODE_WIDTH_MIN,
        NODE_WIDTH_BASE + textLength * NODE_WIDTH_PER_CHAR,
      ),
    ),
    height: sublabel === undefined ? NODE_HEIGHT : NODE_HEIGHT_SUBLABEL,
  };
}

export function placeNode(input: SceneNodeInput, rect: Box): SceneNode {
  return { ...input, ...rect };
}

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function centerOf(node: Box): Point {
  return { x: node.x + node.width / 2, y: node.y + node.height / 2 };
}

function boundaryPoint(node: Box, towardX: number, towardY: number): Point {
  const center = centerOf(node);
  const dx = towardX - center.x;
  const dy = towardY - center.y;
  if (dx === 0 && dy === 0) {
    return center;
  }
  const scaleX = dx === 0 ? Infinity : node.width / 2 / Math.abs(dx);
  const scaleY = dy === 0 ? Infinity : node.height / 2 / Math.abs(dy);
  const scale = Math.min(scaleX, scaleY);
  return { x: center.x + dx * scale, y: center.y + dy * scale };
}

function edgeGeometry(from: Box, to: Box): { start: Point; end: Point } {
  const fromCenter = centerOf(from);
  const toCenter = centerOf(to);
  const start = boundaryPoint(from, toCenter.x, toCenter.y);
  let end = boundaryPoint(to, fromCenter.x, fromCenter.y);
  const length = Math.sqrt(
    (end.x - start.x) * (end.x - start.x) +
      (end.y - start.y) * (end.y - start.y),
  );
  if (length > 8) {
    end = {
      x: end.x - ((end.x - start.x) / length) * 2,
      y: end.y - ((end.y - start.y) / length) * 2,
    };
  }
  return { start, end };
}

function edgeClass(variant: SceneEdgeVariant | undefined): string {
  if (variant === 'implicit') {
    return 'va-edge va-edge-implicit';
  }
  if (variant === 'emphasis') {
    return 'va-edge va-edge-emphasis';
  }
  if (variant === 'async') {
    return 'va-edge va-edge-async';
  }
  if (variant === 'control') {
    return 'va-edge va-edge-control';
  }
  return 'va-edge';
}

function markerDefs(sceneId: string): string {
  const arrowId = `va-arrow-${sceneId}`;
  const emphasisId = `va-arrow-emphasis-${sceneId}`;
  return [
    '<defs>',
    `<marker id="${escapeHtmlAttr(arrowId)}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#94a3b8"></path></marker>`,
    `<marker id="${escapeHtmlAttr(emphasisId)}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#2563eb"></path></marker>`,
    '</defs>',
  ].join('');
}

function renderBoundaries(boundaries: readonly SceneBoundary[]): string {
  return boundaries
    .map(
      (boundary) =>
        `<g class="va-boundary"><rect x="${boundary.x}" y="${boundary.y}" width="${boundary.width}" height="${boundary.height}" rx="12"></rect><text x="${boundary.x + 12}" y="${boundary.y + 20}">${escapeHtmlText(boundary.label)}</text></g>`,
    )
    .join('');
}

function renderEdges(
  sceneId: string,
  edges: readonly SceneEdge[],
  boxesById: ReadonlyMap<string, Box>,
): string {
  return edges
    .flatMap((edge, index) => {
      const from = boxesById.get(edge.from);
      const to = boxesById.get(edge.to);
      if (from === undefined || to === undefined) {
        return [];
      }
      const geometry = edgeGeometry(from, to);
      const marker =
        edge.variant === 'emphasis'
          ? `va-arrow-emphasis-${sceneId}`
          : `va-arrow-${sceneId}`;
      const edgeId = edge.id ?? `edge-${index}`;
      const path = `<path class="${edgeClass(edge.variant)}" data-edge="${escapeHtmlAttr(edgeId)}" data-from="${escapeHtmlAttr(edge.from)}" data-to="${escapeHtmlAttr(edge.to)}" d="M ${geometry.start.x} ${geometry.start.y} L ${geometry.end.x} ${geometry.end.y}" marker-end="url(#${escapeHtmlAttr(marker)})"></path>`;
      if (edge.label === undefined) {
        return [path];
      }
      const label = `<text class="va-edge-label" x="${(geometry.start.x + geometry.end.x) / 2}" y="${(geometry.start.y + geometry.end.y) / 2}" text-anchor="middle" dominant-baseline="middle">${escapeHtmlText(edge.label)}</text>`;
      return [path, label];
    })
    .join('');
}

function nodeDataAttributes(node: SceneNode): string {
  const attributes = [
    `data-node-id="${escapeHtmlAttr(node.id)}"`,
    `data-label="${escapeHtmlAttr(node.label)}"`,
    `data-kind="${escapeHtmlAttr(node.kind)}"`,
  ];
  if (node.description !== undefined) {
    attributes.push(`data-description="${escapeHtmlAttr(node.description)}"`);
  }
  if (node.sublabel !== undefined) {
    attributes.push(`data-sublabel="${escapeHtmlAttr(node.sublabel)}"`);
  }
  if (node.badge !== undefined) {
    attributes.push(`data-badge="${escapeHtmlAttr(node.badge)}"`);
  }
  if (node.group !== undefined) {
    attributes.push(`data-group="${escapeHtmlAttr(node.group)}"`);
  }
  if (node.meta !== undefined && node.meta.length > 0) {
    attributes.push(`data-meta="${escapeHtmlAttr(JSON.stringify(node.meta))}"`);
  }
  return attributes.join(' ');
}

function renderNodes(nodes: readonly SceneNode[]): string {
  return nodes
    .map((node) => {
      const ariaLabel = `${node.label}, ${node.kind}`;
      const lines = [
        `<g class="va-node" tabindex="0" role="button" aria-label="${escapeHtmlAttr(ariaLabel)}" ${nodeDataAttributes(node)}>`,
        `<rect x="${node.x}" y="${node.y}" width="${node.width}" height="${node.height}" fill="${escapeHtmlAttr(nodeFillFor(node.kind))}" rx="8"></rect>`,
      ];
      const labelY =
        node.y + node.height / 2 + (node.sublabel === undefined ? 4 : -4);
      lines.push(
        `<text x="${node.x + node.width / 2}" y="${labelY}" text-anchor="middle">${escapeHtmlText(node.label)}</text>`,
      );
      if (node.sublabel !== undefined) {
        lines.push(
          `<text class="va-node-sublabel" x="${node.x + node.width / 2}" y="${node.y + node.height / 2 + 14}" text-anchor="middle">${escapeHtmlText(node.sublabel)}</text>`,
        );
      }
      lines.push(
        `<title>${escapeHtmlText(node.id)} - ${escapeHtmlText(node.description ?? '')}</title>`,
      );
      lines.push('</g>');
      return lines.join('');
    })
    .join('');
}

export function renderSvgScene(scene: SceneSpec): string {
  const boxesById = new Map<string, Box>();
  for (const boundary of scene.boundaries ?? []) {
    boxesById.set(boundary.id, boundary);
  }
  for (const node of scene.nodes) {
    boxesById.set(node.id, node);
  }
  return [
    `<svg role="group" aria-label="${escapeHtmlAttr(scene.ariaLabel)}">`,
    markerDefs(scene.id),
    '<g class="va-world" data-world>',
    `<g class="va-boundaries">${renderBoundaries(scene.boundaries ?? [])}</g>`,
    `<g class="va-edges">${renderEdges(scene.id, scene.edges, boxesById)}</g>`,
    `<g class="va-nodes">${renderNodes(scene.nodes)}</g>`,
    '</g>',
    '</svg>',
  ].join('');
}

export function renderViewSection(options: {
  readonly scene: SceneSpec;
  readonly title: string;
  readonly note?: string;
}): string {
  const head = [
    '<div class="va-view-head">',
    `<h2>${escapeHtmlText(options.title)}</h2>`,
    `<div class="va-zoom" data-zoom="${escapeHtmlAttr(options.scene.id)}">`,
    '<button type="button" aria-label="Zoom in">+</button>',
    '<button type="button" aria-label="Zoom out">-</button>',
    '<button type="button" aria-label="Fit graph to view">Fit</button>',
    '</div>',
    '</div>',
  ].join('');
  const note =
    options.note === undefined
      ? ''
      : `<p class="va-view-note">${escapeHtmlText(options.note)}</p>`;
  if (options.scene.nodes.length === 0) {
    return `<section class="va-view" aria-label="${escapeHtmlAttr(options.title)}">${head}${note}<p class="va-empty-scene">No elements to display.</p></section>`;
  }
  return [
    `<section class="va-view" aria-label="${escapeHtmlAttr(options.title)}">`,
    head,
    note,
    `<div class="va-viewport" data-scene="${escapeHtmlAttr(options.scene.id)}">`,
    renderSvgScene(options.scene),
    '</div>',
    '</section>',
  ].join('');
}

export interface LegendKind {
  readonly kind: string;
  readonly label: string;
}

export interface LegendVariant {
  readonly variant: SceneEdgeVariant;
  readonly label: string;
}

export function renderSceneToolbar(options: {
  readonly entityNoun: string;
  readonly searchPlaceholder: string;
  readonly kinds: readonly LegendKind[];
  readonly variants?: readonly LegendVariant[];
  readonly boundaryLabel?: string;
}): string {
  const parts = [
    '<div class="va-toolbar">',
    `<input type="search" class="va-search" id="va-search" placeholder="${escapeHtmlAttr(options.searchPlaceholder)}" aria-label="Search ${escapeHtmlAttr(options.entityNoun)}">`,
    '<div class="va-legend">',
  ];
  for (const kind of options.kinds) {
    parts.push(
      `<label class="va-legend-item"><input type="checkbox" checked data-kind-toggle="${escapeHtmlAttr(kind.kind)}" aria-label="Show kind ${escapeHtmlAttr(kind.kind)}"><span class="va-swatch" style="background-color: ${escapeHtmlAttr(nodeFillFor(kind.kind))}"></span><span>${escapeHtmlText(kind.label)}</span></label>`,
    );
  }
  for (const variant of options.variants ?? []) {
    parts.push(
      `<span class="va-legend-item"><span class="va-legend-line va-legend-line-${escapeHtmlAttr(variant.variant)}"></span><span>${escapeHtmlText(variant.label)}</span></span>`,
    );
  }
  if (options.boundaryLabel !== undefined) {
    parts.push(
      `<span class="va-legend-item"><span class="va-legend-boundary"></span><span>${escapeHtmlText(options.boundaryLabel)}</span></span>`,
    );
  }
  parts.push(
    '</div>',
    '<span class="va-count" id="va-count" role="status" aria-live="polite"></span>',
    '</div>',
  );
  return parts.join('');
}

export function renderSceneDrawer(): string {
  return [
    '<aside class="va-drawer" id="va-drawer" role="region" aria-labelledby="va-drawer-title" hidden>',
    '<h2 id="va-drawer-title"></h2>',
    '<p data-drawer-field="description"></p>',
    '<p data-drawer-field="meta"></p>',
    '<button type="button" class="va-drawer-close" aria-label="Close details">Close</button>',
    '</aside>',
  ].join('');
}
