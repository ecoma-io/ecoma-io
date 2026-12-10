import { errorMessage } from '@workspace/process';

import { BEHAVIOR_KIT_JS, UI_CHROME_CSS } from '../domain/behavior-kit';
import {
  buildLiveRuntimeScript,
  collectCssCandidates,
  compileFoundationCss,
  openComponentWorkspace,
} from '../domain/component-compiler';
import { ArtifactError } from '../domain/errors';
import { escapeHtmlAttr, escapeHtmlText } from '../domain/html';
import { GENERATOR_NAME } from '../domain/versions';
import {
  parseUiPrototypePayload,
  protoSpecReferences,
  type UiPrototypePayload,
} from '../domain/types/ui-prototype';
import type {
  EmbeddedMetadata,
  RenderContext,
  RenderedOutput,
  Renderer,
} from '../domain/types';
import { renderStandaloneHtml } from './html-document';

function liveTreeNames(payload: UiPrototypePayload): string[] {
  const names = new Set<string>();
  for (const screen of payload.screens) {
    if (screen.render.kind === 'live') {
      for (const reference of protoSpecReferences(screen.render.tree)) {
        names.add(reference.component);
      }
    }
  }
  return [...names].sort();
}

function transitionTable(payload: UiPrototypePayload): string {
  const rows = (payload.transitions ?? [])
    .map(
      (transition) =>
        `<tr><td><code>${escapeHtmlText(transition.from)}</code></td><td><code>${escapeHtmlText(transition.on)}</code></td><td><code>${escapeHtmlText(transition.to)}</code></td></tr>`,
    )
    .join('');
  if (rows === '') {
    return '';
  }
  return [
    '<h2 class="va-h2">Transitions</h2>',
    '<table class="va-table">',
    '<caption>Prototype flow: the event that moves from one screen to another</caption>',
    '<thead><tr><th scope="col">From</th><th scope="col">Event</th><th scope="col">To</th></tr></thead>',
    `<tbody>${rows}</tbody>`,
    '</table>',
    `<p class="va-muted">Screen ids: <code>${escapeHtmlText(payload.screens.map((screen) => screen.id).join(', '))}</code></p>`,
  ].join('\n');
}

function staticBody(
  payload: UiPrototypePayload,
  markups: ReadonlyMap<string, string>,
): string {
  const nav = payload.screens
    .map(
      (screen) =>
        `<button type="button" data-va-goto="#screen-${escapeHtmlAttr(screen.id)}">${escapeHtmlText(screen.title)}</button>`,
    )
    .join('');
  const sections = payload.screens.map((screen) => {
    const markup =
      screen.render.kind === 'static'
        ? screen.render.nodes
            .map((_node, index) => markups.get(`${screen.id}:${index}`) ?? '')
            .join('')
        : '';
    return [
      `<section id="screen-${escapeHtmlAttr(screen.id)}">`,
      `<h2 class="va-h2">${escapeHtmlText(screen.title)}</h2>`,
      `<div class="va-stage" aria-label="Screen ${escapeHtmlAttr(screen.title)}">${markup}</div>`,
      '</section>',
    ].join('\n');
  });
  return [
    '<main class="va-page">',
    `<h1 class="va-h1">${escapeHtmlText(payload.title)}</h1>`,
    '<p class="va-lede">Static prototype: every screen is pre-rendered from the real primitives.</p>',
    '<div class="va-toolbar">',
    '<div class="va-toolbar-group">',
    '<button type="button" class="va-button" data-va-action="theme" aria-pressed="false">Toggle dark theme</button>',
    '</div>',
    '</div>',
    `<nav class="va-nav" aria-label="Screens">${nav}</nav>`,
    ...sections,
    transitionTable(payload),
    '</main>',
  ].join('\n');
}

function liveBody(parsed: UiPrototypePayload, startMarkup: string): string {
  const goButtons = parsed.screens
    .map(
      (screen) =>
        `<button type="button" class="va-button" data-va-go="${escapeHtmlAttr(screen.id)}"${screen.id === parsed.startScreen ? ' aria-pressed="true"' : ''}>${escapeHtmlText(screen.title)}</button>`,
    )
    .join('');
  return [
    '<main class="va-page">',
    `<h1 class="va-h1">${escapeHtmlText(parsed.title)}</h1>`,
    '<p class="va-lede">Live prototype: the start screen is pre-rendered; the runtime swaps screens on navigation.</p>',
    '<div class="va-toolbar">',
    '<div class="va-toolbar-group">',
    '<button type="button" class="va-button" data-va-action="theme" aria-pressed="false">Toggle dark theme</button>',
    '</div>',
    `<div class="va-toolbar-group" role="group" aria-label="Screens">${goButtons}</div>`,
    '</div>',
    '<div class="va-canvas" data-va-canvas>',
    `<div class="va-stage" id="va-stage" tabindex="-1" aria-label="Prototype stage">${startMarkup}</div>`,
    '</div>',
    transitionTable(parsed),
    '</main>',
  ].join('\n');
}

async function renderStaticMarkups(
  payload: UiPrototypePayload,
  workspaceRoot: string,
): Promise<Map<string, string>> {
  const markups = new Map<string, string>();
  const nodes = payload.screens.flatMap((screen) =>
    screen.render.kind === 'static' ? screen.render.nodes : [],
  );
  const names = [...new Set(nodes.map((node) => node.component))].sort();
  if (names.length === 0) {
    return markups;
  }
  const workspace = await openComponentWorkspace(workspaceRoot, names);
  try {
    for (const screen of payload.screens) {
      if (screen.render.kind !== 'static') {
        continue;
      }
      for (const [index, node] of screen.render.nodes.entries()) {
        markups.set(
          `${screen.id}:${index}`,
          await workspace.renderToString(
            node.component,
            node.props ?? {},
            node.slots,
          ),
        );
      }
    }
  } finally {
    workspace.close();
  }
  return markups;
}

async function liveMarkups(
  payload: UiPrototypePayload,
  workspaceRoot: string,
): Promise<{ startMarkup: string; candidates: string[] }> {
  const start = payload.screens.find(
    (screen) => screen.id === payload.startScreen,
  );
  if (start?.render.kind !== 'live') {
    throw new ArtifactError(
      `start screen "${payload.startScreen}" is missing its live tree`,
    );
  }
  const workspace = await openComponentWorkspace(
    workspaceRoot,
    liveTreeNames(payload),
  );
  try {
    const sources: string[] = [];
    let startMarkup = '';
    for (const screen of payload.screens) {
      if (screen.render.kind !== 'live') {
        continue;
      }
      const markup = await workspace.renderSpec(screen.render.tree);
      sources.push(markup);
      if (screen.id === payload.startScreen) {
        startMarkup = markup;
      }
    }
    return {
      startMarkup,
      candidates: collectCssCandidates(sources),
    };
  } finally {
    workspace.close();
  }
}

export const uiPrototypeHtmlRenderer: Renderer = {
  typeId: 'ui-prototype',
  formatId: 'html',
  async render(
    payload: unknown,
    context: RenderContext,
  ): Promise<RenderedOutput> {
    try {
      const parsed = parseUiPrototypePayload(payload);
      const metadata: EmbeddedMetadata = {
        schema_version: context.schemaVersion,
        artifact_type: context.artifactType,
        generator: GENERATOR_NAME,
        generator_version: context.generatorVersion,
        payload_schema_version: context.payloadSchemaVersion,
      };
      if (parsed.mode === 'live') {
        const [live, runtimeScript] = await Promise.all([
          liveMarkups(parsed, context.workspaceRoot),
          buildLiveRuntimeScript(context.workspaceRoot, liveTreeNames(parsed)),
        ]);
        const foundationCss = await compileFoundationCss(
          context.workspaceRoot,
          live.candidates,
        );
        const document = renderStandaloneHtml({
          title: context.artifactTitle,
          metadata,
          payload: parsed,
          styles: [UI_CHROME_CSS, foundationCss].join('\n'),
          runtimeScript: [BEHAVIOR_KIT_JS, runtimeScript].join('\n'),
          bodyHtml: liveBody(parsed, live.startMarkup),
        });
        return {
          formatId: 'html',
          bytes: new TextEncoder().encode(document),
          sidecarPatch: {},
        };
      }
      const markups = await renderStaticMarkups(parsed, context.workspaceRoot);
      const foundationCss = await compileFoundationCss(
        context.workspaceRoot,
        collectCssCandidates([...markups.values()]),
      );
      const document = renderStandaloneHtml({
        title: context.artifactTitle,
        metadata,
        payload: parsed,
        styles: [UI_CHROME_CSS, foundationCss].join('\n'),
        runtimeScript: BEHAVIOR_KIT_JS,
        bodyHtml: staticBody(parsed, markups),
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
        `ui-prototype render failed: ${errorMessage(error)}`,
      );
    }
  },
};
