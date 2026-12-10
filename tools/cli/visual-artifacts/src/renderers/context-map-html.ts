import { errorMessage } from '@workspace/process';

import { ArtifactError } from '../domain/errors';
import type {
  ContextMapContext,
  ContextMapPayload,
  ContextMapRelationship,
  ContextRelationshipPattern,
} from '../domain/types/context-map';
import { parseContextMapPayload } from '../domain/types/context-map';
import type { RenderContext, RenderedOutput, Renderer } from '../domain/types';
import { GRAPH_RUNTIME_JS } from './shared/graph-runtime';
import { renderArtifactDocument } from './shared/html-shell';
import {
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
  type SceneNodeInput,
  type SceneSpec,
} from './shared/svg-scene';
import { CONTENT_CSS, GRAPH_SCENE_CSS } from './shared/theme';

const PATTERN_LABELS: Record<ContextRelationshipPattern, string> = {
  partnership: 'Partnership',
  'shared-kernel': 'Shared kernel',
  'customer-supplier': 'Customer / supplier',
  conformist: 'Conformist',
  'anticorruption-layer': 'Anticorruption layer',
  'open-host-service': 'Open host service',
  'published-language': 'Published language',
  'separate-ways': 'Separate ways',
};

const KIND_LABELS: Record<string, string> = {
  core: 'Core domain',
  supporting: 'Supporting domain',
  generic: 'Generic domain',
  context: 'Unclassified',
};

function sceneNode(context: ContextMapContext): SceneNodeInput {
  const meta: [string, string][] = [];
  if (context.owner !== undefined) {
    meta.push(['Owner', context.owner]);
  }
  if (context.classification !== undefined) {
    meta.push(['Classification', context.classification]);
  }
  return {
    id: context.id,
    label: context.name,
    kind: context.classification ?? 'context',
    sublabel: context.owner,
    description: context.description,
    meta,
  };
}

function sceneEdge(relationship: ContextMapRelationship): SceneEdge {
  const pattern = PATTERN_LABELS[relationship.pattern];
  return {
    from: relationship.from,
    to: relationship.to,
    label:
      relationship.label === undefined
        ? pattern
        : `${relationship.label} (${pattern})`,
    variant: relationship.pattern === 'shared-kernel' ? 'emphasis' : undefined,
  };
}

async function buildScene(payload: ContextMapPayload): Promise<SceneSpec> {
  const nodes = payload.contexts.map(sceneNode);
  const edges = (payload.relationships ?? []).map(sceneEdge);
  const inputNodes: LayoutInputNode[] = nodes.map((node) => ({
    id: node.id,
    ...nodeBoxSize(node.label, node.sublabel),
  }));
  const inputEdges = edges.map((edge, index) => ({
    id: `edge-${index}`,
    sources: [edge.from],
    targets: [edge.to],
  }));
  const rects = await layeredLayout(inputNodes, inputEdges, {
    'elk.direction': 'RIGHT',
  });
  return {
    id: 'context-map',
    ariaLabel: payload.title,
    nodes: nodes.map((node) => {
      const rect = rects.get(node.id);
      if (rect === undefined) {
        throw new ArtifactError(
          `graph layout did not position node ${node.id}`,
        );
      }
      return placeNode(node, rect);
    }),
    edges,
  };
}

function legendKinds(payload: ContextMapPayload): LegendKind[] {
  const kinds = new Set<string>();
  for (const context of payload.contexts) {
    kinds.add(context.classification ?? 'context');
  }
  return [...kinds]
    .sort()
    .map((kind) => ({ kind, label: KIND_LABELS[kind] ?? kind }));
}

export const contextMapHtmlRenderer: Renderer = {
  typeId: 'context-map',
  formatId: 'html',
  async render(
    payload: unknown,
    context: RenderContext,
  ): Promise<RenderedOutput> {
    try {
      const map = parseContextMapPayload(payload);
      const scene = await buildScene(map);
      const body = [
        '<div id="va-root">',
        renderSceneToolbar({
          entityNoun: 'bounded contexts',
          searchPlaceholder: 'Search bounded contexts (press /)',
          kinds: legendKinds(map),
          variants: [{ variant: 'emphasis', label: 'shared kernel' }],
        }),
        renderViewSection({ scene, title: map.title }),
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
        `context-map render failed: ${errorMessage(error)}`,
      );
    }
  },
};
