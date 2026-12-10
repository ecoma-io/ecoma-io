import { errorMessage } from '@workspace/process';

import { ArtifactError } from '../domain/errors';
import type {
  ArchitectureElement,
  ArchitectureMapPayload,
  ArchitectureRelationship,
  ArchitectureView,
  ArchitectureViewKind,
} from '../domain/types/architecture-map';
import { parseArchitectureMapPayload } from '../domain/types/architecture-map';
import type { RenderContext, RenderedOutput, Renderer } from '../domain/types';
import { GRAPH_RUNTIME_JS } from './shared/graph-runtime';
import { renderArtifactDocument } from './shared/html-shell';
import {
  BOUNDARY_ELK_PADDING,
  layeredLayout,
  type LayoutInputNode,
} from './shared/layout';
import {
  nodeBoxSize,
  placeNode,
  renderSceneDrawer,
  renderSceneToolbar,
  renderViewSection,
  type LegendKind,
  type SceneEdge,
  type SceneNodeInput,
  type SceneSpec,
} from './shared/svg-scene';
import { CONTENT_CSS, GRAPH_SCENE_CSS } from './shared/theme';

const KIND_LABELS: Record<string, string> = {
  person: 'Person',
  'software-system': 'Software system',
  container: 'Container',
  component: 'Component',
  'deployment-node': 'Deployment node',
};

const KINDS_BY_VIEW: Record<
  Exclude<ArchitectureViewKind, 'deployment' | 'filtered'>,
  readonly string[]
> = {
  landscape: ['person', 'software-system'],
  context: ['person', 'software-system'],
  container: ['person', 'software-system', 'container'],
  component: ['container', 'component'],
};

const DEFAULT_VIEWS: readonly ArchitectureView[] = [
  { id: 'landscape', title: 'Landscape', kind: 'landscape' },
];

function includedIds(
  view: ArchitectureView,
  payload: ArchitectureMapPayload,
): Set<string> {
  if (view.kind === 'filtered') {
    return new Set(view.includes ?? []);
  }
  const kinds =
    KINDS_BY_VIEW[
      view.kind as Exclude<ArchitectureViewKind, 'deployment' | 'filtered'>
    ];
  return new Set(
    payload.elements
      .filter((element) => kinds.includes(element.kind))
      .map((element) => element.id),
  );
}

interface ScenePlan {
  readonly nodes: readonly SceneNodeInput[];
  readonly memberNodes: readonly SceneNodeInput[];
  readonly edges: readonly SceneEdge[];
  readonly boundaryInputs: readonly LayoutInputNode[];
  readonly boundaryLabels: readonly { id: string; label: string }[];
}

function elementById(
  payload: ArchitectureMapPayload,
  id: string,
): ArchitectureElement {
  const element = payload.elements.find((candidate) => candidate.id === id);
  if (element === undefined) {
    throw new ArtifactError(`unknown element ${id}`);
  }
  return element;
}

function childIdsByParent(
  payload: ArchitectureMapPayload,
  included: Set<string>,
): Map<string, string[]> {
  const children = new Map<string, string[]>();
  for (const element of payload.elements) {
    if (
      element.parent !== undefined &&
      included.has(element.id) &&
      included.has(element.parent)
    ) {
      const existing = children.get(element.parent);
      if (existing === undefined) {
        children.set(element.parent, [element.id]);
      } else {
        existing.push(element.id);
      }
    }
  }
  return children;
}

function sceneNodeInput(element: ArchitectureElement): SceneNodeInput {
  const meta: [string, string][] = [];
  if (element.technology !== undefined) {
    meta.push(['Technology', element.technology]);
  }
  if (element.parent !== undefined) {
    meta.push(['Parent', element.parent]);
  }
  if (element.tags !== undefined && element.tags.length > 0) {
    meta.push(['Tags', element.tags.join(', ')]);
  }
  return {
    id: element.id,
    label: element.name,
    kind: element.kind,
    sublabel: element.technology,
    description: element.description,
    meta,
  };
}

function sceneEdge(relationship: ArchitectureRelationship): SceneEdge {
  const variant = relationship.tags?.includes('primary')
    ? 'emphasis'
    : relationship.interaction === 'async'
      ? 'async'
      : undefined;
  return {
    from: relationship.from,
    to: relationship.to,
    label: relationship.label,
    variant,
  };
}

function planElementScene(
  payload: ArchitectureMapPayload,
  included: Set<string>,
): ScenePlan {
  const children = childIdsByParent(payload, included);
  const memberOf = new Set<string>();
  for (const memberIds of children.values()) {
    for (const memberId of memberIds) {
      memberOf.add(memberId);
    }
  }
  const nodes: SceneNodeInput[] = [];
  const memberNodes: SceneNodeInput[] = [];
  const boundaryInputs: LayoutInputNode[] = [];
  const boundaryLabels: { id: string; label: string }[] = [];
  for (const element of payload.elements) {
    if (!included.has(element.id) || memberOf.has(element.id)) {
      continue;
    }
    const memberIds = children.get(element.id);
    if (memberIds !== undefined) {
      for (const memberId of memberIds) {
        memberNodes.push(sceneNodeInput(elementById(payload, memberId)));
      }
      boundaryInputs.push({
        id: element.id,
        children: memberIds.map((memberId) => {
          const member = elementById(payload, memberId);
          return {
            id: memberId,
            ...nodeBoxSize(member.name, member.technology),
          };
        }),
        layoutOptions: { 'elk.padding': BOUNDARY_ELK_PADDING },
      });
      boundaryLabels.push({ id: element.id, label: element.name });
      continue;
    }
    nodes.push(sceneNodeInput(element));
  }
  const edges = (payload.relationships ?? [])
    .filter(
      (relationship) =>
        included.has(relationship.from) && included.has(relationship.to),
    )
    .map(sceneEdge);
  return { nodes, memberNodes, edges, boundaryInputs, boundaryLabels };
}

function planDeploymentScene(payload: ArchitectureMapPayload): ScenePlan {
  const nodes: SceneNodeInput[] = [];
  for (const node of payload.deployment?.nodes ?? []) {
    const sublabel = [node.environment, node.technology]
      .filter((part) => part !== undefined)
      .join(' · ');
    nodes.push({
      id: node.id,
      label: node.name,
      kind: 'deployment-node',
      sublabel,
      meta: node.instances.map((instance) => [
        'Instance',
        `${instance.id} -> ${instance.containerId}`,
      ]),
    });
  }
  return {
    nodes,
    memberNodes: [],
    edges: [],
    boundaryInputs: [],
    boundaryLabels: [],
  };
}

async function renderScene(
  view: ArchitectureView,
  payload: ArchitectureMapPayload,
): Promise<SceneSpec> {
  const plan =
    view.kind === 'deployment'
      ? planDeploymentScene(payload)
      : planElementScene(payload, includedIds(view, payload));
  const inputNodes: LayoutInputNode[] = [
    ...plan.nodes.map((node) => ({
      id: node.id,
      ...nodeBoxSize(node.label, node.sublabel),
    })),
    ...plan.boundaryInputs,
  ];
  const inputEdges = plan.edges.map((edge, index) => ({
    id: `edge-${index}`,
    sources: [edge.from],
    targets: [edge.to],
  }));
  const rects = await layeredLayout(inputNodes, inputEdges, {
    'elk.direction': 'RIGHT',
  });
  const nodes = [...plan.nodes, ...plan.memberNodes].map((node) => {
    const rect = rects.get(node.id);
    if (rect === undefined) {
      throw new ArtifactError(`graph layout did not position node ${node.id}`);
    }
    return placeNode(node, rect);
  });
  const boundaries = plan.boundaryLabels.map((boundary) => {
    const rect = rects.get(boundary.id);
    if (rect === undefined) {
      throw new ArtifactError(
        `graph layout did not position boundary ${boundary.id}`,
      );
    }
    return { ...boundary, ...rect };
  });
  return {
    id: view.id,
    ariaLabel: view.title,
    nodes,
    edges: plan.edges,
    boundaries,
  };
}

function legendKinds(payload: ArchitectureMapPayload): LegendKind[] {
  const kinds = new Set<string>();
  for (const element of payload.elements) {
    kinds.add(element.kind);
  }
  if ((payload.deployment?.nodes ?? []).length > 0) {
    kinds.add('deployment-node');
  }
  return [...kinds]
    .sort()
    .map((kind) => ({ kind, label: KIND_LABELS[kind] ?? kind }));
}

function viewNote(view: ArchitectureView): string | undefined {
  if (view.kind === 'deployment') {
    return 'Deployment nodes and their container instances.';
  }
  if (view.kind === 'container') {
    return 'Containers grouped by their owning software system.';
  }
  return undefined;
}

export const architectureMapHtmlRenderer: Renderer = {
  typeId: 'architecture-map',
  formatId: 'html',
  async render(
    payload: unknown,
    context: RenderContext,
  ): Promise<RenderedOutput> {
    try {
      const map = parseArchitectureMapPayload(payload);
      const views = map.views ?? DEFAULT_VIEWS;
      const scenes: SceneSpec[] = [];
      for (const view of views) {
        scenes.push(await renderScene(view, map));
      }
      const body = [
        '<div id="va-root">',
        renderSceneToolbar({
          entityNoun: 'elements',
          searchPlaceholder: 'Search elements (press /)',
          kinds: legendKinds(map),
          variants: [
            { variant: 'emphasis', label: 'emphasis = primary path' },
            { variant: 'async', label: 'async = non-blocking' },
          ],
          boundaryLabel: 'boundary = owning system',
        }),
        ...views.map((view, index) =>
          renderViewSection({
            scene: scenes[index] as SceneSpec,
            title: view.title,
            note: viewNote(view),
          }),
        ),
        renderSceneDrawer(),
        '</div>',
      ].join('');
      const document = renderArtifactDocument({
        context,
        payload: map,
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
        `architecture-map render failed: ${errorMessage(error)}`,
      );
    }
  },
};
