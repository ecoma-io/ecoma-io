import ELK from 'elkjs/lib/elk.bundled.js';
import type { ElkNode } from 'elkjs/lib/elk-api';

import { errorMessage } from '@workspace/process';

import { ArtifactError } from '../../domain/errors';

export const DEFAULT_ELK_LAYOUT_OPTIONS: Record<string, string> = {
  'elk.direction': 'RIGHT',
  'elk.spacing.nodeNode': '24',
  'elk.layered.spacing.nodeNodeBetweenLayers': '56',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
};

export const BOUNDARY_ELK_PADDING = '[top=32,left=18,bottom=18,right=18]';

export const ELK_ALGORITHM_BY_PAYLOAD_ALGORITHM: Record<string, string> = {
  'elk-layered': 'layered',
};

const NODE_HEIGHT = 40;
const NODE_HEIGHT_SUBLABEL = 56;
const NODE_WIDTH_MIN = 120;
const NODE_WIDTH_MAX = 320;
const NODE_WIDTH_PER_CHAR = 7;
const NODE_WIDTH_BASE = 48;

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

export interface LayoutRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface LayoutInputNode {
  readonly id: string;
  readonly width?: number;
  readonly height?: number;
  readonly children?: LayoutInputNode[];
  readonly layoutOptions?: Record<string, string>;
}

export interface LayoutInputEdge {
  readonly id: string;
  readonly sources: string[];
  readonly targets: string[];
}

export interface LayoutInputGraph {
  readonly id: string;
  readonly layoutOptions: Record<string, string>;
  readonly children: LayoutInputNode[];
  readonly edges: LayoutInputEdge[];
}

function collectRects(
  children: readonly ElkNode[] | undefined,
  offsetX: number,
  offsetY: number,
  rects: Map<string, LayoutRect>,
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

export async function runElkLayout(
  graph: LayoutInputGraph,
): Promise<Map<string, LayoutRect>> {
  const elk = new ELK();
  let positioned;
  try {
    positioned = await elk.layout(graph);
  } catch (error) {
    throw new ArtifactError(`graph layout failed: ${errorMessage(error)}`);
  }
  const rects = new Map<string, LayoutRect>();
  collectRects(positioned.children, 0, 0, rects);
  return rects;
}

export async function layeredLayout(
  nodes: readonly LayoutInputNode[],
  edges: readonly LayoutInputEdge[],
  options: Record<string, string | number | boolean> = {},
): Promise<Map<string, LayoutRect>> {
  const textOptions: Record<string, string> = {};
  for (const [key, value] of Object.entries(options)) {
    textOptions[key] = String(value);
  }
  return runElkLayout({
    id: 'va-graph',
    layoutOptions: {
      ...DEFAULT_ELK_LAYOUT_OPTIONS,
      'elk.algorithm': 'layered',
      ...textOptions,
    },
    children: [...nodes],
    edges: [...edges],
  });
}
