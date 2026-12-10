import { errorMessage } from '@workspace/process';

import { ArtifactError } from '../domain/errors';
import type {
  DomainModelElement,
  DomainModelPayload,
  DomainModelRelationship,
} from '../domain/types/domain-model';
import { parseDomainModelPayload } from '../domain/types/domain-model';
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
  aggregate: 'Aggregate',
  entity: 'Entity',
  'value-object': 'Value object',
  'domain-event': 'Domain event',
  'domain-service': 'Domain service',
  policy: 'Policy',
  'read-model': 'Read model',
  port: 'Port',
  'external-model': 'External model',
};

function sceneNode(element: DomainModelElement): SceneNodeInput {
  const meta: [string, string][] = [];
  if (element.identity !== undefined) {
    meta.push(['Identity', element.identity]);
  }
  if (element.aggregate !== undefined) {
    meta.push(['Aggregate', element.aggregate]);
  }
  return {
    id: element.id,
    label: element.name,
    kind: element.kind,
    description: element.description,
    meta,
  };
}

function sceneEdge(relationship: DomainModelRelationship): SceneEdge {
  return {
    from: relationship.from,
    to: relationship.to,
    label: relationship.label,
    variant: relationship.kind === 'emits' ? 'async' : undefined,
  };
}

async function buildScene(payload: DomainModelPayload): Promise<SceneSpec> {
  const memberIdsByAggregate = new Map<string, string[]>();
  for (const element of payload.elements) {
    if (element.aggregate === undefined) {
      continue;
    }
    const members = memberIdsByAggregate.get(element.aggregate);
    if (members === undefined) {
      memberIdsByAggregate.set(element.aggregate, [element.id]);
    } else {
      members.push(element.id);
    }
  }
  const nodes: SceneNodeInput[] = payload.elements.map(sceneNode);
  const boundaryInputs: LayoutInputNode[] = [];
  const boundaryLabels: { id: string; label: string }[] = [];
  for (const [aggregateId, memberIds] of memberIdsByAggregate) {
    const aggregate = payload.elements.find(
      (element) => element.id === aggregateId,
    );
    if (aggregate === undefined) {
      continue;
    }
    boundaryInputs.push({
      id: aggregateId,
      children: memberIds.map((memberId) => {
        const member = payload.elements.find(
          (element) => element.id === memberId,
        );
        if (member === undefined) {
          throw new ArtifactError(`unknown member ${memberId}`);
        }
        return { id: memberId, ...nodeBoxSize(member.name) };
      }),
      layoutOptions: { 'elk.padding': BOUNDARY_ELK_PADDING },
    });
    boundaryLabels.push({ id: aggregateId, label: aggregate.name });
  }
  const memberIds = new Set<string>();
  for (const element of payload.elements) {
    if (element.aggregate !== undefined) {
      memberIds.add(element.id);
    }
  }
  const looseNodes = nodes.filter(
    (node) => !memberIds.has(node.id) && !memberIdsByAggregate.has(node.id),
  );
  const edges = (payload.relationships ?? []).map(sceneEdge);
  const inputNodes: LayoutInputNode[] = [
    ...looseNodes.map((node) => ({
      id: node.id,
      ...nodeBoxSize(node.label, node.sublabel),
    })),
    ...boundaryInputs,
  ];
  const inputEdges = edges.map((edge, index) => ({
    id: `edge-${index}`,
    sources: [edge.from],
    targets: [edge.to],
  }));
  const rects = await layeredLayout(inputNodes, inputEdges, {
    'elk.direction': 'RIGHT',
  });
  const sceneNodes = looseNodes.map((node) => {
    const rect = rects.get(node.id);
    if (rect === undefined) {
      throw new ArtifactError(`graph layout did not position node ${node.id}`);
    }
    return placeNode(node, rect);
  });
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
    id: 'domain-model',
    ariaLabel: payload.title,
    nodes: [...sceneNodes, ...boundaryMemberNodes(payload, rects)],
    edges,
    boundaries,
  };
}

function boundaryMemberNodes(
  payload: DomainModelPayload,
  rects: ReadonlyMap<
    string,
    { x: number; y: number; width: number; height: number }
  >,
): SceneSpec['nodes'] {
  const memberNodes: SceneNode[] = [];
  for (const element of payload.elements) {
    if (element.aggregate === undefined) {
      continue;
    }
    const rect = rects.get(element.id);
    if (rect === undefined) {
      throw new ArtifactError(
        `graph layout did not position node ${element.id}`,
      );
    }
    memberNodes.push(placeNode(sceneNode(element), rect));
  }
  return memberNodes;
}

function legendKinds(payload: DomainModelPayload): LegendKind[] {
  const kinds = new Set<string>();
  for (const element of payload.elements) {
    kinds.add(element.kind);
  }
  return [...kinds]
    .sort()
    .map((kind) => ({ kind, label: KIND_LABELS[kind] ?? kind }));
}

export const domainModelHtmlRenderer: Renderer = {
  typeId: 'domain-model',
  formatId: 'html',
  async render(
    payload: unknown,
    context: RenderContext,
  ): Promise<RenderedOutput> {
    try {
      const model = parseDomainModelPayload(payload);
      const scene = await buildScene(model);
      const body = [
        '<div id="va-root">',
        renderSceneToolbar({
          entityNoun: 'model elements',
          searchPlaceholder: 'Search model elements (press /)',
          kinds: legendKinds(model),
          boundaryLabel: 'boundary = aggregate',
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
        `domain-model render failed: ${errorMessage(error)}`,
      );
    }
  },
};
