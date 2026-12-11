import { errorMessage } from '@workspace/process';

import { ArtifactError } from '../domain/errors';
import type {
  KnowledgeMapEdge,
  KnowledgeMapNode,
  KnowledgeMapPayload,
} from '../domain/types/knowledge-map';
import { parseKnowledgeMapPayload } from '../domain/types/knowledge-map';
import type { RenderContext, RenderedOutput, Renderer } from '../domain/types';
import { GRAPH_RUNTIME_JS } from './shared/graph-runtime';
import { renderArtifactDocument } from './shared/html-shell';
import {
  BOUNDARY_ELK_PADDING,
  layeredLayout,
  nodeBoxSize,
  type LayoutInputNode,
} from './shared/layout';
import {
  placeNode,
  renderSceneDrawer,
  renderSceneToolbar,
  renderViewSection,
  type LegendKind,
  type SceneEdge,
  type SceneNode,
  type SceneNodeInput,
  type SceneSpec,
} from './shared/svg-scene';
import { CONTENT_CSS, GRAPH_SCENE_CSS } from './shared/theme';

const KIND_LABELS: Record<string, string> = {
  'bounded-context': 'Bounded context',
  subdomain: 'Subdomain',
  aggregate: 'Aggregate',
  entity: 'Entity',
  'value-object': 'Value object',
  invariant: 'Invariant',
  port: 'Port',
  module: 'Module',
  'domain-event': 'Domain event',
  'domain-service': 'Domain service',
  'use-case': 'Use case',
  command: 'Command',
  query: 'Query',
  'architecture-decision': 'Architecture decision',
  'layer-contract': 'Layer contract',
  verification: 'Verification',
  'domain-vision': 'Domain vision',
  'context-relationship': 'Context relationship',
  term: 'Term',
  scenario: 'Scenario',
  'business-rule': 'Business rule',
};

function sceneNode(node: KnowledgeMapNode): SceneNodeInput {
  const meta: [string, string][] = [['Status', node.status]];
  const sources = node.sources ?? [];
  if (sources.length > 0) {
    meta.push([
      'Sources',
      sources.map((source) => `${source.path}#${source.symbol}`).join('; '),
    ]);
  }
  return {
    id: node.id,
    label: node.label,
    kind: node.kind,
    description: node.summary,
    meta,
  };
}

function sceneEdge(edge: KnowledgeMapEdge): SceneEdge {
  return {
    from: edge.from,
    to: edge.to,
    label: edge.kind,
  };
}

async function buildScene(payload: KnowledgeMapPayload): Promise<SceneSpec> {
  const memberIdsByContext = new Map<string, string[]>();
  for (const node of payload.nodes) {
    const members = memberIdsByContext.get(node.context);
    if (members === undefined) {
      memberIdsByContext.set(node.context, [node.id]);
    } else {
      members.push(node.id);
    }
  }
  const nodesById = new Map(payload.nodes.map((node) => [node.id, node]));
  const boundaryInputs: LayoutInputNode[] = [];
  const boundaryLabels: { id: string; label: string }[] = [];
  for (const [context, memberIds] of memberIdsByContext) {
    boundaryInputs.push({
      id: context,
      children: memberIds.map((memberId) => {
        const member = nodesById.get(memberId);
        if (member === undefined) {
          throw new ArtifactError(`unknown member ${memberId}`);
        }
        return { id: memberId, ...nodeBoxSize(member.label) };
      }),
      layoutOptions: { 'elk.padding': BOUNDARY_ELK_PADDING },
    });
    boundaryLabels.push({ id: context, label: context });
  }
  const edges = payload.edges.map(sceneEdge);
  const inputEdges = edges.map((edge, index) => ({
    id: `edge-${index}`,
    sources: [edge.from],
    targets: [edge.to],
  }));
  const rects = await layeredLayout(boundaryInputs, inputEdges, {
    'elk.direction': 'RIGHT',
  });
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
    id: 'knowledge-map',
    ariaLabel: payload.title,
    nodes: sceneNodes,
    edges,
    boundaries,
  };
}

function legendKinds(payload: KnowledgeMapPayload): LegendKind[] {
  const kinds = new Set<string>();
  for (const node of payload.nodes) {
    kinds.add(node.kind);
  }
  return [...kinds]
    .sort()
    .map((kind) => ({ kind, label: KIND_LABELS[kind] ?? kind }));
}

export const knowledgeMapHtmlRenderer: Renderer = {
  typeId: 'knowledge-map',
  formatId: 'html',
  async render(
    payload: unknown,
    context: RenderContext,
  ): Promise<RenderedOutput> {
    try {
      const model = parseKnowledgeMapPayload(payload);
      const scene = await buildScene(model);
      const body = [
        '<div id="va-root">',
        renderSceneToolbar({
          entityNoun: 'knowledge artifacts',
          searchPlaceholder: 'Search knowledge artifacts (press /)',
          kinds: legendKinds(model),
          boundaryLabel: 'boundary = bounded context',
        }),
        renderViewSection({ scene, title: model.title }),
        renderSceneDrawer(),
        '</div>',
      ].join('');
      const document = renderArtifactDocument({
        context,
        payload: model,
        styles: `${GRAPH_SCENE_CSS}
${CONTENT_CSS}`,
        runtimeScript: GRAPH_RUNTIME_JS,
        bodyHtml: body,
      });
      return {
        formatId: 'html',
        bytes: new TextEncoder().encode(document),
        sidecarPatch: {},
      };
    } catch (error) {
      if (error instanceof ArtifactError) {
        throw error;
      }
      throw new ArtifactError(
        `knowledge-map render failed: ${errorMessage(error)}`,
      );
    }
  },
};
