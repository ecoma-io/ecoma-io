import { ArtifactError } from '../../domain/errors';
import type {
  DiagramBoundary,
  DiagramNode,
  DiagramPayload,
} from '../../domain/types/diagram';
import {
  BOUNDARY_ELK_PADDING,
  layeredLayout,
  nodeBoxSize,
  type LayoutInputNode,
} from './layout';
import {
  placeNode,
  type SceneEdge,
  type SceneNode,
  type SceneNodeInput,
  type SceneSpec,
} from './svg-scene';

function sceneNode(node: DiagramNode): SceneNodeInput {
  const meta: [string, string][] = [];
  if (node.sublabel !== undefined) {
    meta.push(['Sublabel', node.sublabel]);
  }
  return {
    id: node.id,
    label: node.label,
    kind: node.kind ?? 'module',
    description: node.description,
    sublabel: node.sublabel,
    meta: meta.length > 0 ? meta : undefined,
  };
}

function sceneEdge(edge: DiagramPayload['edges'][number]): SceneEdge {
  return {
    from: edge.from,
    to: edge.to,
    label: edge.label,
    variant: edge.variant,
  };
}

export async function buildDiagramScene(
  payload: DiagramPayload,
  sceneId: string,
): Promise<SceneSpec> {
  const nodesById = new Map(payload.nodes.map((node) => [node.id, node]));
  const boundaryByNode = new Map<string, DiagramBoundary>();
  const boundaryInputs: LayoutInputNode[] = [];
  const boundaryLabels: { id: string; label: string }[] = [];
  for (const boundary of payload.boundaries ?? []) {
    boundaryInputs.push({
      id: boundary.id,
      children: boundary.contains.map((memberId) => {
        const member = nodesById.get(memberId);
        if (member === undefined) {
          throw new ArtifactError(`unknown member ${memberId}`);
        }
        boundaryByNode.set(memberId, boundary);
        return { id: memberId, ...nodeBoxSize(member.label, member.sublabel) };
      }),
      layoutOptions: { 'elk.padding': BOUNDARY_ELK_PADDING },
    });
    boundaryLabels.push({ id: boundary.id, label: boundary.label });
  }
  const looseInputs: LayoutInputNode[] = [];
  for (const node of payload.nodes) {
    if (boundaryByNode.has(node.id)) {
      continue;
    }
    looseInputs.push({
      id: node.id,
      ...nodeBoxSize(node.label, node.sublabel),
    });
  }
  const edges = payload.edges.map(sceneEdge);
  const inputEdges = edges.map((edge, index) => ({
    id: `edge-${index}`,
    sources: [edge.from],
    targets: [edge.to],
  }));
  const rects = await layeredLayout(
    [...boundaryInputs, ...looseInputs],
    inputEdges,
    {
      'elk.direction': 'RIGHT',
    },
  );
  const sceneNodes: SceneNode[] = [];
  for (const node of payload.nodes) {
    const rect = rects.get(node.id);
    if (rect === undefined) {
      throw new ArtifactError(`graph layout did not position node ${node.id}`);
    }
    sceneNodes.push(placeNode(sceneNode(node), rect));
  }
  const boundaries = boundaryLabels.map((boundary) => {
    const rect = rects.get(boundary.id);
    if (rect === undefined) {
      throw new ArtifactError(
        `graph layout did not position boundary ${boundary.id}`,
      );
    }
    return { ...boundary, ...rect };
  });
  return {
    id: sceneId,
    ariaLabel: payload.title,
    nodes: sceneNodes,
    edges,
    boundaries,
  };
}
