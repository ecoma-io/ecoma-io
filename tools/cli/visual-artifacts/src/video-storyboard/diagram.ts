import ELK from 'elkjs/lib/elk.bundled.js';
import type { ElkNode } from 'elkjs/lib/elk-api';

import { errorMessage } from '@workspace/process';

import { ArtifactError } from '../domain/errors';
import type { CodebaseMapPayload } from '../domain/types/codebase-map';
import type {
  DiagramBoundaryGeometry,
  DiagramEdgeGeometry,
  DiagramGeometry,
  DiagramNodeGeometry,
} from './types';

export const DIAGRAM_VIEWPORT_WIDTH = 1000;
export const DIAGRAM_VIEWPORT_HEIGHT = 600;

const NODE_HEIGHT = 40;
const NODE_HEIGHT_SUBLABEL = 56;
const NODE_WIDTH_MIN = 120;
const NODE_WIDTH_MAX = 320;
const NODE_WIDTH_PER_CHAR = 7;
const NODE_WIDTH_BASE = 48;
const BOUNDARY_ELK_PADDING = '[top=32,left=18,bottom=18,right=18]';

const LAYOUT_OPTIONS: Record<string, string> = {
  'elk.direction': 'RIGHT',
  'elk.spacing.nodeNode': '24',
  'elk.layered.spacing.nodeNodeBetweenLayers': '56',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
};

const ELK_ALGORITHM_BY_PAYLOAD_ALGORITHM: Record<string, string> = {
  'elk-layered': 'layered',
};

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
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

function nodeWidth(labelLength: number): number {
  return Math.min(
    NODE_WIDTH_MAX,
    Math.max(
      NODE_WIDTH_MIN,
      NODE_WIDTH_BASE + labelLength * NODE_WIDTH_PER_CHAR,
    ),
  );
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
    const input: ElkLayoutInputNode = {
      id: node.id,
      width: nodeWidth(Math.max(node.label.length, node.sublabel?.length ?? 0)),
      height: node.sublabel === undefined ? NODE_HEIGHT : NODE_HEIGHT_SUBLABEL,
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
  rects: Map<string, Rect>,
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
      w: child.width,
      h: child.height,
    });
    collectRects(child.children, offsetX + child.x, offsetY + child.y, rects);
  }
}

export async function layoutDiagram(
  payload: CodebaseMapPayload,
): Promise<DiagramGeometry> {
  const algorithm =
    ELK_ALGORITHM_BY_PAYLOAD_ALGORITHM[payload.layout.algorithm];
  if (algorithm === undefined) {
    throw new ArtifactError(
      `unsupported layout algorithm ${payload.layout.algorithm}`,
    );
  }
  const elk = new ELK();
  const graph: ElkLayoutInputGraph = {
    id: 'va-storyboard-diagram',
    layoutOptions: {
      ...LAYOUT_OPTIONS,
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
  const rects = new Map<string, Rect>();
  collectRects(positioned.children, 0, 0, rects);
  const nodes: DiagramNodeGeometry[] = payload.nodes.map((node) => {
    const rect = rects.get(node.id);
    if (rect === undefined) {
      throw new ArtifactError(`graph layout did not position node ${node.id}`);
    }
    return {
      id: node.id,
      label: node.label,
      kind: node.kind,
      group: node.group,
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
    };
  });
  const boundaries: DiagramBoundaryGeometry[] = (payload.boundaries ?? []).map(
    (boundary) => {
      const rect = rects.get(boundary.id);
      if (rect === undefined) {
        throw new ArtifactError(
          `graph layout did not position boundary ${boundary.id}`,
        );
      }
      return {
        id: boundary.id,
        label: boundary.label,
        x: rect.x,
        y: rect.y,
        w: rect.w,
        h: rect.h,
      };
    },
  );
  const minX = Math.min(
    0,
    ...nodes.map((node) => node.x),
    ...boundaries.map((boundary) => boundary.x),
  );
  const minY = Math.min(
    0,
    ...nodes.map((node) => node.y),
    ...boundaries.map((boundary) => boundary.y),
  );
  const width = Math.max(
    DIAGRAM_VIEWPORT_WIDTH,
    ...nodes.map((node) => node.x + node.w - minX),
    ...boundaries.map((boundary) => boundary.x + boundary.w - minX),
  );
  const height = Math.max(
    DIAGRAM_VIEWPORT_HEIGHT,
    ...nodes.map((node) => node.y + node.h - minY),
    ...boundaries.map((boundary) => boundary.y + boundary.h - minY),
  );
  const edges: DiagramEdgeGeometry[] = payload.edges.map((edge) => ({
    from: edge.from,
    to: edge.to,
    ...(edge.variant === undefined ? {} : { variant: edge.variant }),
  }));
  return {
    width,
    height,
    nodes: nodes.map((node) => ({
      ...node,
      x: node.x - minX,
      y: node.y - minY,
    })),
    boundaries: boundaries.map((boundary) => ({
      ...boundary,
      x: boundary.x - minX,
      y: boundary.y - minY,
    })),
    edges,
  };
}
