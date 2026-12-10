import { errorMessage } from '@workspace/process';

import { BEHAVIOR_KIT_JS, UI_CHROME_CSS } from '../domain/behavior-kit';
import {
  collectCssCandidates,
  compileFoundationCss,
  openComponentWorkspace,
} from '../domain/component-compiler';
import { ArtifactError } from '../domain/errors';
import { escapeHtmlAttr, escapeHtmlText } from '../domain/html';
import { GENERATOR_NAME } from '../domain/versions';
import {
  featureDesignReferences,
  parseFeatureDesignPayload,
  type DesignNode,
  type DesignScreen,
  type FeatureDesignPayload,
} from '../domain/types/feature-design';
import type {
  EmbeddedMetadata,
  RenderContext,
  RenderedOutput,
  Renderer,
} from '../domain/types';
import { renderStandaloneHtml } from './html-document';

function nodeMarkupById(
  markups: ReadonlyMap<string, string>,
  screenIndex: number,
  nodeIndex: number,
): string {
  return markups.get(`${screenIndex}:${nodeIndex}`) ?? '';
}

function annotationList(node: DesignNode): string {
  const annotations = node.annotations ?? [];
  if (annotations.length === 0) {
    return '';
  }
  return `<ul class="va-annotations">${annotations
    .map(
      (annotation) =>
        `<li><span class="va-annotation-id">${escapeHtmlText(annotation.id)}</span> ${escapeHtmlText(annotation.text)}</li>`,
    )
    .join('')}</ul>`;
}

function stateDisclosure(
  screenIndex: number,
  nodeIndex: number,
  node: DesignNode,
  markups: ReadonlyMap<string, string>,
): string {
  const states = node.states ?? [];
  if (states.length === 0) {
    return '';
  }
  return states
    .map((state, stateIndex) => {
      const targetId = `va-state-${screenIndex}-${nodeIndex}-${stateIndex}`;
      const markup =
        markups.get(`${screenIndex}:${nodeIndex}:${stateIndex}`) ??
        nodeMarkupById(markups, screenIndex, nodeIndex);
      return [
        '<div class="va-disclosure">',
        `<button type="button" class="va-button" data-va-target="${escapeHtmlAttr(targetId)}" aria-expanded="false">State: ${escapeHtmlText(state.label)}</button>`,
        `<div id="${escapeHtmlAttr(targetId)}" hidden>${markup}</div>`,
        '</div>',
      ].join('');
    })
    .join('');
}

function nodeBlock(
  screenIndex: number,
  nodeIndex: number,
  node: DesignNode,
  markups: ReadonlyMap<string, string>,
): string {
  const label =
    node.label === undefined
      ? ''
      : `<p class="va-muted">${escapeHtmlText(node.label)} · <code>${escapeHtmlText(node.component)}</code></p>`;
  return [
    '<div class="va-node">',
    label,
    nodeMarkupById(markups, screenIndex, nodeIndex),
    annotationList(node),
    stateDisclosure(screenIndex, nodeIndex, node, markups),
    '</div>',
  ].join('\n');
}

function screenSection(
  screen: DesignScreen,
  screenIndex: number,
  markups: ReadonlyMap<string, string>,
): string {
  const transitionRows = (screen.transitions ?? [])
    .map(
      (transition) =>
        `<tr><td><code>${escapeHtmlText(transition.on)}</code></td><td><code>${escapeHtmlText(transition.to)}</code></td></tr>`,
    )
    .join('');
  return [
    `<section id="screen-${escapeHtmlAttr(screen.id)}">`,
    `<h2 class="va-h2">${escapeHtmlText(screen.title)}</h2>`,
    screen.summary === undefined
      ? ''
      : `<p class="va-lede">${escapeHtmlText(screen.summary)}</p>`,
    `<div class="va-screen">${screen.nodes
      .map((node, nodeIndex) =>
        nodeBlock(screenIndex, nodeIndex, node, markups),
      )
      .join('')}</div>`,
    transitionRows === ''
      ? ''
      : [
          '<h3 class="va-h3">Transitions</h3>',
          '<table class="va-table">',
          '<caption>Events that move the flow to another screen</caption>',
          '<thead><tr><th scope="col">Event</th><th scope="col">Target screen</th></tr></thead>',
          `<tbody>${transitionRows}</tbody>`,
          '</table>',
        ].join(''),
    '</section>',
  ].join('\n');
}

function serializeBodyHtml(
  payload: FeatureDesignPayload,
  markups: ReadonlyMap<string, string>,
): string {
  const nav = payload.screens
    .map(
      (screen) =>
        `<button type="button" data-va-goto="#screen-${escapeHtmlAttr(screen.id)}">${escapeHtmlText(screen.title)}</button>`,
    )
    .join('');
  const context =
    payload.context === undefined
      ? ''
      : `<p class="va-lede">${escapeHtmlText(payload.context)}</p>`;
  return [
    '<main class="va-page">',
    `<h1 class="va-h1">${escapeHtmlText(payload.title)}</h1>`,
    context,
    '<div class="va-toolbar">',
    '<div class="va-toolbar-group">',
    '<button type="button" class="va-button" data-va-action="theme" aria-pressed="false">Toggle dark theme</button>',
    '</div>',
    '<div class="va-toolbar-group" role="group" aria-label="Canvas width">',
    '<button type="button" class="va-button" data-va-viewport="375" aria-pressed="false">Mobile</button>',
    '<button type="button" class="va-button" data-va-viewport="768" aria-pressed="false">Tablet</button>',
    '<button type="button" class="va-button" data-va-viewport="1120" aria-pressed="true">Desktop</button>',
    '</div>',
    '</div>',
    `<nav class="va-nav" aria-label="Screens">${nav}</nav>`,
    '<div class="va-canvas" data-va-canvas>',
    ...payload.screens.map((screen, index) =>
      screenSection(screen, index, markups),
    ),
    '</div>',
    '</main>',
  ].join('\n');
}

async function renderMarkups(
  payload: FeatureDesignPayload,
  workspaceRoot: string,
): Promise<Map<string, string>> {
  const references = featureDesignReferences(payload);
  const names = [...new Set(references.map((entry) => entry.component))].sort();
  const markups = new Map<string, string>();
  if (names.length === 0) {
    return markups;
  }
  const workspace = await openComponentWorkspace(workspaceRoot, names);
  try {
    for (const [screenIndex, screen] of payload.screens.entries()) {
      for (const [nodeIndex, node] of screen.nodes.entries()) {
        markups.set(
          `${screenIndex}:${nodeIndex}`,
          await workspace.renderToString(
            node.component,
            node.props ?? {},
            node.slots,
          ),
        );
        for (const [stateIndex, state] of (node.states ?? []).entries()) {
          markups.set(
            `${screenIndex}:${nodeIndex}:${stateIndex}`,
            await workspace.renderToString(
              node.component,
              { ...node.props, ...state.props },
              node.slots,
            ),
          );
        }
      }
    }
  } finally {
    workspace.close();
  }
  return markups;
}

export const featureDesignHtmlRenderer: Renderer = {
  typeId: 'feature-design',
  formatId: 'html',
  async render(
    payload: unknown,
    context: RenderContext,
  ): Promise<RenderedOutput> {
    try {
      const parsed = parseFeatureDesignPayload(payload);
      const markups = await renderMarkups(parsed, context.workspaceRoot);
      const foundationCss = await compileFoundationCss(
        context.workspaceRoot,
        collectCssCandidates([...markups.values()]),
      );
      const metadata: EmbeddedMetadata = {
        schema_version: context.schemaVersion,
        artifact_type: context.artifactType,
        generator: GENERATOR_NAME,
        generator_version: context.generatorVersion,
        payload_schema_version: context.payloadSchemaVersion,
      };
      const document = renderStandaloneHtml({
        title: context.artifactTitle,
        metadata,
        payload: parsed,
        styles: [UI_CHROME_CSS, foundationCss].join('\n'),
        runtimeScript: BEHAVIOR_KIT_JS,
        bodyHtml: serializeBodyHtml(parsed, markups),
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
        `feature-design render failed: ${errorMessage(error)}`,
      );
    }
  },
};
