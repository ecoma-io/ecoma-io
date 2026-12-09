import ELK from 'elkjs/lib/elk.bundled.js';
import type { ElkNode } from 'elkjs/lib/elk-api';

import { errorMessage } from '@workspace/process';

import { serializeEmbeddedJson } from '../domain/canonical';
import { ArtifactError } from '../domain/errors';
import { CANONICAL_CSP, escapeHtmlAttr, escapeHtmlText } from '../domain/html';
import { GENERATOR_NAME } from '../domain/versions';
import type {
  CodebaseMapBoundary,
  CodebaseMapNode,
  CodebaseMapPayload,
} from '../domain/types/codebase-map';
import { parseCodebaseMapPayload } from '../domain/types/codebase-map';
import type {
  EmbeddedMetadata,
  RenderContext,
  RenderedOutput,
  Renderer,
} from '../domain/types';

export const DEFAULT_ELK_LAYOUT_OPTIONS: Record<string, string> = {
  'elk.direction': 'RIGHT',
  'elk.spacing.nodeNode': '24',
  'elk.layered.spacing.nodeNodeBetweenLayers': '56',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
};

const BOUNDARY_ELK_PADDING = '[top=32,left=18,bottom=18,right=18]';

export const ELK_ALGORITHM_BY_PAYLOAD_ALGORITHM: Record<string, string> = {
  'elk-layered': 'layered',
};

const KIND_COLORS: Record<string, string> = {
  app: '#2563eb',
  lib: '#059669',
  tool: '#7c3aed',
  infra: '#d97706',
  e2e: '#db2777',
  external: '#64748b',
};

const NODE_HEIGHT = 40;
const NODE_HEIGHT_SUBLABEL = 56;
const NODE_WIDTH_MIN = 120;
const NODE_WIDTH_MAX = 320;
const NODE_WIDTH_PER_CHAR = 7;
const NODE_WIDTH_BASE = 48;

interface PositionedRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface PositionedCodebaseMapNode extends CodebaseMapNode, PositionedRect {}

interface PositionedCodebaseMapBoundary
  extends CodebaseMapBoundary, PositionedRect {}

interface PayloadLayout {
  readonly nodes: PositionedCodebaseMapNode[];
  readonly boundaries: PositionedCodebaseMapBoundary[];
}

function nodeWidth(node: CodebaseMapNode): number {
  const textLength = Math.max(node.label.length, node.sublabel?.length ?? 0);
  return Math.min(
    NODE_WIDTH_MAX,
    Math.max(
      NODE_WIDTH_MIN,
      NODE_WIDTH_BASE + textLength * NODE_WIDTH_PER_CHAR,
    ),
  );
}

function nodeHeight(node: CodebaseMapNode): number {
  return node.sublabel === undefined ? NODE_HEIGHT : NODE_HEIGHT_SUBLABEL;
}

interface ElkLayoutInputNode {
  readonly id: string;
  width?: number;
  height?: number;
  children?: ElkLayoutInputNode[];
  layoutOptions?: Record<string, string>;
}

interface ElkLayoutInputEdge {
  readonly id: string;
  readonly sources: string[];
  readonly targets: string[];
}

interface ElkLayoutInputGraph {
  readonly id: string;
  readonly layoutOptions: Record<string, string>;
  readonly children: ElkLayoutInputNode[];
  readonly edges: ElkLayoutInputEdge[];
}

function elkChildren(payload: CodebaseMapPayload): ElkLayoutInputNode[] {
  const boundaries = payload.boundaries ?? [];
  const boundaryIdByNodeId = new Map<string, string>();
  for (const boundary of boundaries) {
    for (const nodeId of boundary.wraps) {
      boundaryIdByNodeId.set(nodeId, boundary.id);
    }
  }
  const membersByBoundaryId = new Map<string, ElkLayoutInputNode[]>();
  const looseNodes: ElkLayoutInputNode[] = [];
  for (const node of payload.nodes) {
    const input = {
      id: node.id,
      width: nodeWidth(node),
      height: nodeHeight(node),
    };
    const boundaryId = boundaryIdByNodeId.get(node.id);
    if (boundaryId === undefined) {
      looseNodes.push(input);
      continue;
    }
    const members = membersByBoundaryId.get(boundaryId);
    if (members === undefined) {
      membersByBoundaryId.set(boundaryId, [input]);
    } else {
      members.push(input);
    }
  }
  return [
    ...boundaries.map((boundary) => {
      const members = membersByBoundaryId.get(boundary.id);
      if (members === undefined) {
        throw new ArtifactError(`boundary ${boundary.id} wraps no known node`);
      }
      return {
        id: boundary.id,
        children: members,
        layoutOptions: { 'elk.padding': BOUNDARY_ELK_PADDING },
      };
    }),
    ...looseNodes,
  ];
}

function collectRects(
  children: readonly ElkNode[] | undefined,
  offsetX: number,
  offsetY: number,
  rects: Map<string, PositionedRect>,
): void {
  for (const child of children ?? []) {
    if (
      child.x === undefined ||
      child.y === undefined ||
      child.width === undefined ||
      child.height === undefined
    ) {
      throw new ArtifactError(`graph layout did not position node ${child.id}`);
    }
    rects.set(child.id, {
      x: offsetX + child.x,
      y: offsetY + child.y,
      width: child.width,
      height: child.height,
    });
    collectRects(child.children, offsetX + child.x, offsetY + child.y, rects);
  }
}

async function layoutPayload(
  payload: CodebaseMapPayload,
): Promise<PayloadLayout> {
  if (payload.nodes.length === 0) {
    return { nodes: [], boundaries: [] };
  }
  const algorithm =
    ELK_ALGORITHM_BY_PAYLOAD_ALGORITHM[payload.layout.algorithm];
  if (algorithm === undefined) {
    throw new ArtifactError(
      `unsupported layout algorithm ${payload.layout.algorithm}`,
    );
  }
  const elk = new ELK();
  const graph: ElkLayoutInputGraph = {
    id: 'va-graph',
    layoutOptions: {
      ...DEFAULT_ELK_LAYOUT_OPTIONS,
      'elk.algorithm': algorithm,
      ...payload.layout.options,
    },
    children: elkChildren(payload),
    edges: payload.edges.map((edge, index) => ({
      id: `va-edge-${index}`,
      sources: [edge.from],
      targets: [edge.to],
    })),
  };
  let positioned;
  try {
    positioned = await elk.layout(graph);
  } catch (error) {
    throw new ArtifactError(`graph layout failed: ${errorMessage(error)}`);
  }
  const rects = new Map<string, PositionedRect>();
  collectRects(positioned.children, 0, 0, rects);
  return {
    nodes: payload.nodes.map((node) => {
      const rect = rects.get(node.id);
      if (rect === undefined) {
        throw new ArtifactError(
          `graph layout did not position node ${node.id}`,
        );
      }
      return { ...node, ...rect };
    }),
    boundaries: (payload.boundaries ?? []).map((boundary) => {
      const rect = rects.get(boundary.id);
      if (rect === undefined) {
        throw new ArtifactError(
          `graph layout did not position boundary ${boundary.id}`,
        );
      }
      return { ...boundary, ...rect };
    }),
  };
}

const STYLE_CSS = `:root { color-scheme: light; }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body { font-family: system-ui, sans-serif; color: #0f172a; background: #ffffff; }
#va-root { display: flex; flex-direction: column; height: 100vh; }
.va-toolbar { display: flex; align-items: center; gap: 16px; padding: 8px 16px; border-bottom: 1px solid #e2e8f0; flex-wrap: wrap; }
.va-search { flex: 0 1 240px; padding: 6px 10px; border: 1px solid #cbd5e1; border-radius: 6px; font: inherit; }
.va-legend { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.va-legend-item { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; }
.va-swatch { width: 12px; height: 12px; border-radius: 3px; }
.va-legend-line { width: 18px; height: 0; border-top: 2px solid #94a3b8; }
.va-legend-line-emphasis { border-top-color: #2563eb; border-top-width: 3px; }
.va-legend-line-async { border-top-style: dashed; }
.va-legend-line-control { border-top-style: dotted; }
.va-legend-boundary { width: 12px; height: 12px; border: 1.5px solid #cbd5e1; background: #f1f5f9; border-radius: 3px; }
.va-count { margin-left: auto; font-size: 13px; color: #64748b; }
.va-viewport { position: relative; flex: 1; overflow: hidden; background: #f8fafc; cursor: grab; }
.va-viewport.va-panning { cursor: grabbing; }
.va-viewport svg { width: 100%; height: 100%; display: block; }
.va-boundary rect { fill: #f1f5f9; stroke: #cbd5e1; stroke-width: 1.5; }
.va-boundary text { fill: #64748b; font-size: 12px; font-weight: 600; font-family: system-ui, sans-serif; pointer-events: none; }
.va-edge { fill: none; stroke: #94a3b8; stroke-width: 1.5; }
.va-edge-implicit { stroke-dasharray: 6 4; }
.va-edge-emphasis { stroke: #2563eb; stroke-width: 2.5; }
.va-edge-async { stroke-dasharray: 8 4; }
.va-edge-control { stroke-dasharray: 1.5 4; stroke-linecap: round; }
.va-edge-label { fill: #334155; font-size: 11px; font-family: system-ui, sans-serif; paint-order: stroke; stroke: #f8fafc; stroke-width: 3px; stroke-linejoin: round; pointer-events: none; }
.va-edge-active, .va-edge-selected { stroke: #2563eb; stroke-width: 2.5; }
.va-edge-dim, .va-node-dim { opacity: 0.12; }
.va-node { cursor: pointer; }
.va-node rect { stroke: #ffffff; stroke-width: 1.5; }
.va-node text { fill: #ffffff; font-size: 13px; font-family: system-ui, sans-serif; pointer-events: none; }
.va-node .va-node-sublabel { font-size: 10px; opacity: 0.8; }
.va-node:focus { outline: none; }
.va-node:focus rect, .va-node-selected rect { stroke: #0f172a; stroke-width: 2.5; }
.va-drawer { position: absolute; top: 12px; right: 12px; width: 280px; max-height: calc(100% - 24px); overflow: auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 16px; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12); }
.va-drawer h2 { margin: 0 0 8px; font-size: 16px; }
.va-drawer p { margin: 4px 0; font-size: 13px; color: #334155; overflow-wrap: anywhere; }
.va-drawer-close { margin-top: 8px; padding: 4px 12px; border: 1px solid #cbd5e1; border-radius: 6px; background: #ffffff; font: inherit; cursor: pointer; }
.va-empty { margin: auto; padding: 32px; text-align: center; color: #64748b; font-size: 15px; }`;

const RUNTIME_BODY = `(function () {
  'use strict';
  var payloadElement = document.getElementById('va-payload');
  var rootElement = document.getElementById('va-root');
  if (payloadElement === null || rootElement === null) {
    return;
  }
  var data = JSON.parse(payloadElement.textContent);
  var nodes = data.nodes;
  var edges = data.edges;
  var boundaries = data.boundaries === undefined ? [] : data.boundaries;
  nodes.forEach(function (node) {
    if (typeof node.description !== 'string') {
      node.description = '';
    }
  });
  if (nodes.length === 0) {
    var empty = document.createElement('p');
    empty.className = 'va-empty';
    empty.textContent = 'No projects to display.';
    rootElement.appendChild(empty);
    return;
  }
  var svgNamespace = 'http://www.w3.org/2000/svg';
  var fallbackColor = '#64748b';
  var state = { scale: 1, panX: 0, panY: 0, query: '', selectedId: null, activeKinds: {} };
  function colorFor(kind) {
    return VA_KIND_COLORS[kind] || fallbackColor;
  }
  var nodesById = {};
  nodes.forEach(function (node) {
    nodesById[node.id] = node;
  });
  var toolbar = document.createElement('div');
  toolbar.className = 'va-toolbar';
  var searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'va-search';
  searchInput.placeholder = 'Search projects (press /)';
  searchInput.setAttribute('aria-label', 'Search projects');
  toolbar.appendChild(searchInput);
  var legend = document.createElement('div');
  legend.className = 'va-legend';
  var kinds = [];
  var kindSeen = {};
  nodes.forEach(function (node) {
    if (!kindSeen[node.kind]) {
      kindSeen[node.kind] = true;
      kinds.push(node.kind);
    }
  });
  kinds.sort();
  kinds.forEach(function (kind) {
    var item = document.createElement('label');
    item.className = 'va-legend-item';
    var checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = true;
    checkbox.setAttribute('aria-label', 'Show kind ' + kind);
    var swatch = document.createElement('span');
    swatch.className = 'va-swatch';
    swatch.style.backgroundColor = colorFor(kind);
    var text = document.createElement('span');
    text.textContent = kind;
    item.appendChild(checkbox);
    item.appendChild(swatch);
    item.appendChild(text);
    legend.appendChild(item);
    checkbox.addEventListener('change', function () {
      state.activeKinds[kind] = checkbox.checked;
      applyFilters();
    });
  });
  var variants = [];
  var variantSeen = {};
  edges.forEach(function (edge) {
    if (edge.variant !== undefined && !variantSeen[edge.variant]) {
      variantSeen[edge.variant] = true;
      variants.push(edge.variant);
    }
  });
  variants.sort();
  var variantMeanings = {
    emphasis: 'emphasis = primary path',
    async: 'async = non-blocking',
    control: 'control = configuration'
  };
  variants.forEach(function (variant) {
    var item = document.createElement('span');
    item.className = 'va-legend-item';
    var sample = document.createElement('span');
    sample.className = 'va-legend-line va-legend-line-' + variant;
    var text = document.createElement('span');
    text.textContent = variantMeanings[variant];
    item.appendChild(sample);
    item.appendChild(text);
    legend.appendChild(item);
  });
  if (boundaries.length > 0) {
    var item = document.createElement('span');
    item.className = 'va-legend-item';
    var sample = document.createElement('span');
    sample.className = 'va-legend-boundary';
    var text = document.createElement('span');
    text.textContent = 'boundary = subsystem';
    item.appendChild(sample);
    item.appendChild(text);
    legend.appendChild(item);
  }
  toolbar.appendChild(legend);
  var countLabel = document.createElement('span');
  countLabel.className = 'va-count';
  toolbar.appendChild(countLabel);
  rootElement.appendChild(toolbar);
  var viewport = document.createElement('div');
  viewport.className = 'va-viewport';
  rootElement.appendChild(viewport);
  var svg = document.createElementNS(svgNamespace, 'svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Project dependency graph');
  viewport.appendChild(svg);
  var world = document.createElementNS(svgNamespace, 'g');
  svg.appendChild(world);
  var boundaryGroup = document.createElementNS(svgNamespace, 'g');
  world.appendChild(boundaryGroup);
  boundaries.forEach(function (boundary) {
    var region = document.createElementNS(svgNamespace, 'g');
    region.setAttribute('class', 'va-boundary');
    var rect = document.createElementNS(svgNamespace, 'rect');
    rect.setAttribute('x', String(boundary.x));
    rect.setAttribute('y', String(boundary.y));
    rect.setAttribute('width', String(boundary.width));
    rect.setAttribute('height', String(boundary.height));
    rect.setAttribute('rx', '12');
    var label = document.createElementNS(svgNamespace, 'text');
    label.setAttribute('x', String(boundary.x + 12));
    label.setAttribute('y', String(boundary.y + 20));
    label.textContent = boundary.label;
    region.appendChild(rect);
    region.appendChild(label);
    boundaryGroup.appendChild(region);
  });
  var edgeGroup = document.createElementNS(svgNamespace, 'g');
  world.appendChild(edgeGroup);
  var nodeGroup = document.createElementNS(svgNamespace, 'g');
  world.appendChild(nodeGroup);
  function centerOf(node) {
    return { x: node.x + node.width / 2, y: node.y + node.height / 2 };
  }
  var edgeEntries = [];
  edges.forEach(function (edge) {
    var path = document.createElementNS(svgNamespace, 'path');
    var from = nodesById[edge.from];
    var to = nodesById[edge.to];
    if (from === undefined || to === undefined) {
      return;
    }
    var start = centerOf(from);
    var end = centerOf(to);
    path.setAttribute('d', 'M ' + start.x + ' ' + start.y + ' L ' + end.x + ' ' + end.y);
    var kindClass = edge.kind === 'static' ? 'va-edge va-edge-static' : 'va-edge va-edge-implicit';
    var variantClass = edge.variant === 'emphasis' ? ' va-edge-emphasis' : edge.variant === 'async' ? ' va-edge-async' : edge.variant === 'control' ? ' va-edge-control' : '';
    path.setAttribute('class', kindClass + variantClass);
    edgeGroup.appendChild(path);
    var label = null;
    if (edge.label !== undefined) {
      label = document.createElementNS(svgNamespace, 'text');
      label.setAttribute('x', String((start.x + end.x) / 2));
      label.setAttribute('y', String((start.y + end.y) / 2));
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('dominant-baseline', 'middle');
      label.setAttribute('class', 'va-edge-label');
      label.textContent = edge.label;
      edgeGroup.appendChild(label);
    }
    edgeEntries.push({ edge: edge, path: path, label: label });
  });
  var nodeEntries = [];
  var clickSuppressed = false;
  nodes.forEach(function (node) {
    var group = document.createElementNS(svgNamespace, 'g');
    group.setAttribute('class', 'va-node');
    group.setAttribute('tabindex', '0');
    var rect = document.createElementNS(svgNamespace, 'rect');
    rect.setAttribute('x', String(node.x));
    rect.setAttribute('y', String(node.y));
    rect.setAttribute('width', String(node.width));
    rect.setAttribute('height', String(node.height));
    rect.setAttribute('fill', colorFor(node.kind));
    rect.setAttribute('rx', '8');
    var label = document.createElementNS(svgNamespace, 'text');
    label.setAttribute('x', String(node.x + node.width / 2));
    label.setAttribute('y', String(node.y + node.height / 2 + (node.sublabel === undefined ? 4 : -4)));
    label.setAttribute('text-anchor', 'middle');
    label.textContent = node.label;
    var description = document.createElementNS(svgNamespace, 'title');
    description.textContent = node.id + ' - ' + node.description;
    group.appendChild(rect);
    group.appendChild(label);
    if (node.sublabel !== undefined) {
      var sublabel = document.createElementNS(svgNamespace, 'text');
      sublabel.setAttribute('x', String(node.x + node.width / 2));
      sublabel.setAttribute('y', String(node.y + node.height / 2 + 14));
      sublabel.setAttribute('text-anchor', 'middle');
      sublabel.setAttribute('class', 'va-node-sublabel');
      sublabel.textContent = node.sublabel;
      group.appendChild(sublabel);
    }
    group.appendChild(description);
    group.addEventListener('click', function () {
      if (clickSuppressed) {
        return;
      }
      openDrawer(node);
    });
    group.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openDrawer(node);
      }
    });
    group.addEventListener('pointerenter', function () {
      highlight(node, true);
    });
    group.addEventListener('pointerleave', function () {
      highlight(node, false);
    });
    nodeGroup.appendChild(group);
    nodeEntries.push({ node: node, group: group });
  });
  var drawer = document.createElement('aside');
  drawer.className = 'va-drawer';
  drawer.hidden = true;
  var drawerTitle = document.createElement('h2');
  var drawerDescription = document.createElement('p');
  var drawerSublabel = document.createElement('p');
  var drawerTag = document.createElement('p');
  var drawerKind = document.createElement('p');
  var drawerGroup = document.createElement('p');
  var closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'va-drawer-close';
  closeButton.textContent = 'Close';
  closeButton.addEventListener('click', function () {
    closeDrawer();
  });
  drawer.appendChild(drawerTitle);
  drawer.appendChild(drawerDescription);
  drawer.appendChild(drawerSublabel);
  drawer.appendChild(drawerTag);
  drawer.appendChild(drawerKind);
  drawer.appendChild(drawerGroup);
  drawer.appendChild(closeButton);
  viewport.appendChild(drawer);
  function openDrawer(node) {
    drawerTitle.textContent = node.label;
    drawerDescription.textContent = node.description === '' ? 'No description.' : node.description;
    drawerSublabel.hidden = node.sublabel === undefined;
    drawerSublabel.textContent = node.sublabel === undefined ? '' : 'Sublabel: ' + node.sublabel;
    drawerTag.hidden = node.tag === undefined;
    drawerTag.textContent = node.tag === undefined ? '' : 'Tag: ' + node.tag;
    drawerKind.textContent = 'Kind: ' + node.kind;
    drawerGroup.textContent = 'Group: ' + node.group;
    drawer.hidden = false;
    state.selectedId = node.id;
    applySelection();
  }
  function closeDrawer() {
    drawer.hidden = true;
    state.selectedId = null;
    applySelection();
  }
  function highlight(node, active) {
    edgeEntries.forEach(function (entry) {
      if (entry.edge.from === node.id || entry.edge.to === node.id) {
        entry.path.classList.toggle('va-edge-active', active);
      }
    });
  }
  function applySelection() {
    nodeEntries.forEach(function (entry) {
      entry.group.classList.toggle('va-node-selected', entry.node.id === state.selectedId);
    });
    edgeEntries.forEach(function (entry) {
      var connected = state.selectedId !== null && (entry.edge.from === state.selectedId || entry.edge.to === state.selectedId);
      entry.path.classList.toggle('va-edge-selected', connected);
    });
  }
  function matchesSearch(node) {
    var query = state.query.trim().toLowerCase();
    if (query === '') {
      return true;
    }
    return node.label.toLowerCase().indexOf(query) !== -1 || node.id.toLowerCase().indexOf(query) !== -1 || node.description.toLowerCase().indexOf(query) !== -1;
  }
  function kindActive(node) {
    return state.activeKinds[node.kind] !== false;
  }
  function applyFilters() {
    var visibleCount = 0;
    nodeEntries.forEach(function (entry) {
      var visible = matchesSearch(entry.node) && kindActive(entry.node);
      if (visible) {
        visibleCount += 1;
      }
      entry.group.classList.toggle('va-node-dim', !visible);
    });
    edgeEntries.forEach(function (entry) {
      var from = nodesById[entry.edge.from];
      var to = nodesById[entry.edge.to];
      var visible = from !== undefined && to !== undefined && matchesSearch(from) && kindActive(from) && matchesSearch(to) && kindActive(to);
      entry.path.classList.toggle('va-edge-dim', !visible);
      if (entry.label !== null) {
        entry.label.classList.toggle('va-edge-dim', !visible);
      }
    });
    countLabel.textContent = visibleCount + ' of ' + nodes.length + ' projects';
  }
  searchInput.addEventListener('input', function () {
    state.query = searchInput.value;
    applyFilters();
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      closeDrawer();
      return;
    }
    var targetIsField = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
    if (event.key === '/' && !targetIsField) {
      event.preventDefault();
      searchInput.focus();
    }
  });
  function applyTransform() {
    world.setAttribute('transform', 'translate(' + state.panX + ' ' + state.panY + ') scale(' + state.scale + ')');
  }
  viewport.addEventListener('wheel', function (event) {
    event.preventDefault();
    var bounds = viewport.getBoundingClientRect();
    var pointerX = event.clientX - bounds.left;
    var pointerY = event.clientY - bounds.top;
    var factor = event.deltaY < 0 ? 1.1 : 0.9;
    var nextScale = Math.min(4, Math.max(0.2, state.scale * factor));
    state.panX = pointerX - ((pointerX - state.panX) * nextScale) / state.scale;
    state.panY = pointerY - ((pointerY - state.panY) * nextScale) / state.scale;
    state.scale = nextScale;
    applyTransform();
  }, { passive: false });
  var panning = null;
  viewport.addEventListener('pointerdown', function (event) {
    clickSuppressed = false;
    panning = { startX: event.clientX, startY: event.clientY, panX: state.panX, panY: state.panY, moved: false };
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('va-panning');
  });
  viewport.addEventListener('pointermove', function (event) {
    if (panning === null) {
      return;
    }
    var dx = event.clientX - panning.startX;
    var dy = event.clientY - panning.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      panning.moved = true;
    }
    state.panX = panning.panX + dx;
    state.panY = panning.panY + dy;
    applyTransform();
  });
  viewport.addEventListener('pointerup', function () {
    if (panning === null) {
      return;
    }
    viewport.classList.remove('va-panning');
    clickSuppressed = panning.moved;
    panning = null;
  });
  applyTransform();
  applyFilters();
})();`;

const RUNTIME_JS = `var VA_KIND_COLORS = ${serializeEmbeddedJson(KIND_COLORS)};
${RUNTIME_BODY}`;

function serializeDocument(
  payload: CodebaseMapPayload,
  positionedNodes: PositionedCodebaseMapNode[],
  positionedBoundaries: PositionedCodebaseMapBoundary[],
  context: RenderContext,
): string {
  const metadata: EmbeddedMetadata = {
    schema_version: context.schemaVersion,
    artifact_type: context.artifactType,
    generator: GENERATOR_NAME,
    generator_version: context.generatorVersion,
    payload_schema_version: context.payloadSchemaVersion,
  };
  const runtimePayload: CodebaseMapPayload =
    positionedBoundaries.length === 0
      ? { ...payload, nodes: positionedNodes }
      : {
          ...payload,
          nodes: positionedNodes,
          boundaries: positionedBoundaries,
        };
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '  <head>',
    '    <meta charset="utf-8" />',
    '    <meta name="viewport" content="width=device-width, initial-scale=1" />',
    `    <meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttr(CANONICAL_CSP)}" />`,
    `    <title>${escapeHtmlText(context.artifactTitle)}</title>`,
    '    <script type="application/json" id="va-metadata">',
    `      ${serializeEmbeddedJson(metadata)}`,
    '    </script>',
    '    <style>',
    STYLE_CSS,
    '    </style>',
    '  </head>',
    '  <body>',
    '    <div id="va-root"></div>',
    '    <script type="application/json" id="va-payload">',
    `      ${serializeEmbeddedJson(runtimePayload)}`,
    '    </script>',
    '    <script>',
    RUNTIME_JS,
    '    </script>',
    '  </body>',
    '</html>',
    '',
  ].join('\n');
}

export const codebaseMapHtmlRenderer: Renderer = {
  typeId: 'codebase-map',
  formatId: 'html',
  async render(
    payload: unknown,
    context: RenderContext,
  ): Promise<RenderedOutput> {
    const map = parseCodebaseMapPayload(payload);
    const layout = await layoutPayload(map);
    const document = serializeDocument(
      map,
      layout.nodes,
      layout.boundaries,
      context,
    );
    return {
      formatId: 'html',
      bytes: new TextEncoder().encode(document),
      sidecarPatch: {},
    };
  },
};
