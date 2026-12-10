import { ArtifactError } from '../domain/errors';
import type { CodebaseMapPayload } from '../domain/types/codebase-map';
import {
  BOUNDARY_ELK_PADDING,
  DEFAULT_ELK_LAYOUT_OPTIONS,
  ELK_ALGORITHM_BY_PAYLOAD_ALGORITHM,
  nodeBoxSize,
  runElkLayout,
  type LayoutInputGraph,
  type LayoutInputNode,
} from '../renderers/shared/layout';
import type {
  DiagramBoundaryGeometry,
  DiagramEdgeGeometry,
  DiagramGeometry,
  DiagramNodeGeometry,
} from './types';

export const DIAGRAM_VIEWPORT_WIDTH = 1000;
export const DIAGRAM_VIEWPORT_HEIGHT = 600;

function elkChildren(payload: CodebaseMapPayload): LayoutInputNode[] {
  const boundaries = payload.boundaries ?? [];
  const boundaryIdByNodeId = new Map<string, string>();
  for (const boundary of boundaries) {
    for (const nodeId of boundary.wraps) {
      boundaryIdByNodeId.set(nodeId, boundary.id);
    }
  }
  const membersByBoundaryId = new Map<string, LayoutInputNode[]>();
  const looseNodes: LayoutInputNode[] = [];
  for (const node of payload.nodes) {
    const input: LayoutInputNode = {
      id: node.id,
      ...nodeBoxSize(node.label, node.sublabel),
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
  const graph: LayoutInputGraph = {
    id: 'va-storyboard-diagram',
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
  const rects = await runElkLayout(graph);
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
      w: rect.width,
      h: rect.height,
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
        w: rect.width,
        h: rect.height,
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
