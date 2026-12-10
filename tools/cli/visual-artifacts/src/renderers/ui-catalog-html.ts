import { errorMessage } from '@workspace/process';

import { BEHAVIOR_KIT_JS, UI_CHROME_CSS } from '../domain/behavior-kit';
import {
  collectCssCandidates,
  compileFoundationCss,
} from '../domain/component-compiler';
import { ArtifactError } from '../domain/errors';
import { escapeHtmlAttr, escapeHtmlText } from '../domain/html';
import { GENERATOR_NAME } from '../domain/versions';
import {
  parseUiCatalogPayload,
  type UiCatalogComponent,
  type UiCatalogPayload,
} from '../domain/types/ui-catalog';
import type {
  EmbeddedMetadata,
  RenderContext,
  RenderedOutput,
  Renderer,
} from '../domain/types';
import { renderStandaloneHtml } from './html-document';

function slug(value: string): string {
  return value
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, '-')
    .replaceAll(/^-+|-+$/gu, '');
}

function componentAnchor(component: UiCatalogComponent): string {
  return `c-${slug(component.name)}`;
}

function propRows(component: UiCatalogComponent): string {
  return component.props
    .map((prop) => {
      const types = prop.types.length === 0 ? '—' : prop.types.join(' | ');
      const defaultValue =
        prop.defaultValue === undefined ? '—' : String(prop.defaultValue);
      return [
        '<tr>',
        `<td><code>${escapeHtmlText(prop.name)}</code></td>`,
        `<td><code>${escapeHtmlText(types)}</code></td>`,
        `<td>${prop.required ? 'yes' : 'no'}</td>`,
        `<td><code>${escapeHtmlText(defaultValue)}</code></td>`,
        '</tr>',
      ].join('');
    })
    .join('');
}

function axisChips(component: UiCatalogComponent): string {
  if (component.axes.length === 0) {
    return '<p class="va-muted">No variant axes exported by this component.</p>';
  }
  return component.axes
    .map(
      (axis) =>
        `<p class="va-muted"><code>${escapeHtmlText(axis.prop)}</code>: ${axis.values
          .map(
            (value) => `<span class="va-chip">${escapeHtmlText(value)}</span>`,
          )
          .join(' ')}</p>`,
    )
    .join('');
}

function rekaChips(component: UiCatalogComponent): string {
  const parts = component.rekaParts ?? [];
  if (parts.length === 0) {
    return '';
  }
  return `<p class="va-muted">reka-ui parts: ${parts
    .map((part) => `<span class="va-chip">${escapeHtmlText(part)}</span>`)
    .join(' ')}</p>`;
}

function cellCard(component: UiCatalogComponent, index: number): string {
  const cell = component.cells[index];
  if (cell === undefined) {
    return '';
  }
  const propSummary =
    Object.keys(cell.props).length === 0 ? '{}' : JSON.stringify(cell.props);
  return [
    `<li class="va-cell" data-va-item data-va-component="${escapeHtmlAttr(component.name)}">`,
    `<div class="va-cell-preview">${cell.markup}</div>`,
    `<span class="va-cell-meta">${escapeHtmlText(cell.label)} · ${escapeHtmlText(propSummary)}</span>`,
    '</li>',
  ].join('');
}

function componentSection(component: UiCatalogComponent): string {
  const source = component.sourceRef;
  const sourceLabel =
    source === undefined
      ? ''
      : `<p class="va-source">source: <code>${escapeHtmlText(source.path)}</code>${
          source.lineRange === undefined
            ? ''
            : ` (lines ${source.lineRange[0]}-${source.lineRange[1]})`
        }</p>`;
  return [
    `<section id="${escapeHtmlAttr(componentAnchor(component))}">`,
    `<h2 class="va-h2">${escapeHtmlText(component.name)}</h2>`,
    `<p class="va-source">import: <code>${escapeHtmlText(component.importPath)}</code></p>`,
    sourceLabel,
    `<h3 class="va-h3">Props</h3>`,
    component.props.length === 0
      ? '<p class="va-muted">This component declares no runtime props.</p>'
      : [
          '<table class="va-table">',
          '<caption>Runtime prop declarations compiled from the component source</caption>',
          '<thead><tr><th scope="col">Prop</th><th scope="col">Types</th><th scope="col">Required</th><th scope="col">Default</th></tr></thead>',
          `<tbody>${propRows(component)}</tbody>`,
          '</table>',
        ].join(''),
    `<h3 class="va-h3">Variant axes</h3>`,
    axisChips(component),
    rekaChips(component),
    `<h3 class="va-h3">Rendered cells</h3>`,
    `<ul class="va-cells">${component.cells
      .map((_cell, index) => cellCard(component, index))
      .join('')}</ul>`,
    '</section>',
  ].join('\n');
}

function serializeBodyHtml(payload: UiCatalogPayload): string {
  const options = payload.components
    .map(
      (component) =>
        `<option value="${escapeHtmlAttr(component.name)}">${escapeHtmlText(component.name)}</option>`,
    )
    .join('');
  const nav = payload.components
    .map(
      (component) =>
        `<button type="button" data-va-goto="#${escapeHtmlAttr(componentAnchor(component))}">${escapeHtmlText(component.name)}</button>`,
    )
    .join('');
  return [
    '<main class="va-page">',
    `<h1 class="va-h1">${escapeHtmlText(payload.title)}</h1>`,
    `<p class="va-source">source: ${escapeHtmlText(payload.source)} · digest: <code>${escapeHtmlText(payload.digest)}</code></p>`,
    '<div class="va-toolbar">',
    '<div class="va-toolbar-group">',
    '<button type="button" class="va-button" data-va-action="theme" aria-pressed="false">Toggle dark theme</button>',
    '</div>',
    '<div class="va-toolbar-group">',
    '<label for="va-component-filter">Component</label>',
    `<select id="va-component-filter" data-va-filter="component"><option value="all">All</option>${options}</select>`,
    '<label for="va-search">Search</label>',
    '<input id="va-search" type="search" data-va-search placeholder="cell label or prop" />',
    '<span class="va-muted" data-va-count></span>',
    '</div>',
    '</div>',
    `<nav class="va-nav" aria-label="Components">${nav}</nav>`,
    ...payload.components.map(componentSection),
    '</main>',
  ].join('\n');
}

export const uiCatalogHtmlRenderer: Renderer = {
  typeId: 'ui-catalog',
  formatId: 'html',
  async render(
    payload: unknown,
    context: RenderContext,
  ): Promise<RenderedOutput> {
    try {
      const parsed = parseUiCatalogPayload(payload);
      const candidates = collectCssCandidates(
        parsed.components.flatMap((component) =>
          component.cells.map((cell) => cell.markup),
        ),
      );
      const foundationCss = await compileFoundationCss(
        context.workspaceRoot,
        candidates,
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
        bodyHtml: serializeBodyHtml(parsed),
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
        `ui-catalog render failed: ${errorMessage(error)}`,
      );
    }
  },
};
