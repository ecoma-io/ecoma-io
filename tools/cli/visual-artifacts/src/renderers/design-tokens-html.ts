import { errorMessage } from '@workspace/process';

import { ArtifactError } from '../domain/errors';
import { escapeHtmlAttr, escapeHtmlText } from '../domain/html';
import { GENERATOR_NAME } from '../domain/versions';
import type {
  DesignTokenContrast,
  DesignTokenEntry,
  DesignTokenTheme,
  DesignTokensPayload,
} from '../domain/types/design-tokens';
import { parseDesignTokensPayload } from '../domain/types/design-tokens';
import type {
  EmbeddedMetadata,
  RenderContext,
  RenderedOutput,
  Renderer,
} from '../domain/types';
import { renderStandaloneHtml } from './html-document';

const STYLE_CSS = `:root { color-scheme: light; }
* { box-sizing: border-box; }
html, body { margin: 0; }
body { font-family: system-ui, sans-serif; color: #0f172a; background: #f8fafc; line-height: 1.55; }
.va-tokens { max-width: 1080px; margin: 0 auto; padding: 32px 24px 64px; }
.va-tokens h1 { margin: 0 0 8px; font-size: 30px; line-height: 1.2; }
.va-source { margin: 0 0 24px; font-size: 13px; color: #64748b; font-family: ui-monospace, monospace; overflow-wrap: anywhere; }
.va-tokens h2 { margin: 32px 0 12px; font-size: 20px; }
.va-tokens h3 { margin: 20px 0 8px; font-size: 16px; }
.va-tokens p { margin: 0 0 10px; font-size: 14px; color: #334155; }
.va-legend { font-size: 13px; color: #475569; }
.va-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; padding: 0; margin: 0; list-style: none; }
.va-card { padding: 12px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; }
.va-swatch { height: 48px; border-radius: 6px; border: 1px solid #cbd5e1; margin-bottom: 8px; }
.va-name { display: block; font-family: ui-monospace, monospace; font-size: 12px; font-weight: 600; color: #0f172a; overflow-wrap: anywhere; }
.va-value { display: block; font-family: ui-monospace, monospace; font-size: 12px; color: #64748b; overflow-wrap: anywhere; }
.va-table { width: 100%; border-collapse: collapse; font-size: 13px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; }
.va-table th, .va-table td { padding: 6px 10px; border-bottom: 1px solid #e2e8f0; text-align: left; vertical-align: middle; }
.va-table thead th { background: #f1f5f9; font-size: 12px; text-transform: uppercase; letter-spacing: 0.03em; color: #475569; }
.va-table code { font-family: ui-monospace, monospace; font-size: 12px; }
.va-swatch-cell { width: 56px; }
.va-mini { display: inline-block; width: 32px; height: 20px; border-radius: 4px; border: 1px solid #cbd5e1; vertical-align: middle; }
.va-matrix th, .va-matrix td { padding: 4px 6px; font-size: 12px; text-align: center; }
.va-matrix thead th:first-child, .va-matrix tbody th { text-align: left; }
.va-matrix .va-row-head { font-family: ui-monospace, monospace; font-size: 11px; white-space: nowrap; }
.va-ratio { display: inline-block; padding: 1px 6px; border-radius: 4px; font-family: ui-monospace, monospace; font-size: 11px; font-weight: 700; color: #ffffff; }
.va-ratio-aaa { background: #15803d; }
.va-ratio-aa { background: #4d7c0f; }
.va-ratio-aa-large { background: #a16207; }
.va-ratio-fail { background: #b91c1c; }
.va-empty-cell { color: #cbd5e1; }
@media (max-width: 640px) { .va-tokens { padding: 20px 14px 48px; } .va-tokens h1 { font-size: 24px; } }`;

function shortTokenName(name: string): string {
  return name.startsWith('--ecoma-color-')
    ? name.slice('--ecoma-color-'.length)
    : name;
}

function contrastTierClass(ratio: number): string {
  if (ratio >= 7) {
    return 'va-ratio-aaa';
  }
  if (ratio >= 4.5) {
    return 'va-ratio-aa';
  }
  if (ratio >= 3) {
    return 'va-ratio-aa-large';
  }
  return 'va-ratio-fail';
}

function contrastFor(
  contrast: readonly DesignTokenContrast[],
  themeId: string,
  foreground: string,
  background: string,
): DesignTokenContrast | undefined {
  return contrast.find(
    (entry) =>
      entry.theme === themeId &&
      entry.foreground === foreground &&
      entry.background === background,
  );
}

function swatchCard(token: DesignTokenEntry): string {
  return [
    '<li class="va-card">',
    `<span class="va-swatch" style="background:${escapeHtmlAttr(token.value)}"></span>`,
    `<span class="va-name">${escapeHtmlText(token.name)}</span>`,
    `<span class="va-value">${escapeHtmlText(token.value)}</span>`,
    '</li>',
  ].join('');
}

function tokenRow(token: DesignTokenEntry, swatches: boolean): string {
  const swatchCell = swatches
    ? `<td class="va-swatch-cell"><span class="va-mini" style="background:${escapeHtmlAttr(token.value)}"></span></td>`
    : '';
  return `<tr>${swatchCell}<td><code>${escapeHtmlText(token.name)}</code></td><td><code>${escapeHtmlText(token.value)}</code></td></tr>`;
}

function tokenRows(
  tokens: readonly DesignTokenEntry[],
  swatches: boolean,
): string {
  return tokens.map((token) => tokenRow(token, swatches)).join('');
}

function tokenTable(
  caption: string,
  tokens: readonly DesignTokenEntry[],
  swatches: boolean,
): string {
  const head = swatches
    ? '<th scope="col">Swatch</th><th scope="col">Token</th><th scope="col">Value</th>'
    : '<th scope="col">Token</th><th scope="col">Value</th>';
  return [
    '<table class="va-table">',
    `<caption class="va-legend">${escapeHtmlText(caption)}</caption>`,
    `<thead><tr>${head}</tr></thead>`,
    `<tbody>${tokenRows(tokens, swatches)}</tbody>`,
    '</table>',
  ].join('');
}

function contrastMatrix(
  theme: DesignTokenTheme,
  contrast: readonly DesignTokenContrast[],
): string {
  const names = theme.tokens.map((token) => token.name);
  const headCells = [
    '<th scope="col"><span class="va-row-head">foreground \\ background</span></th>',
    ...names.map(
      (name) =>
        `<th scope="col"><span class="va-row-head">${escapeHtmlText(shortTokenName(name))}</span></th>`,
    ),
  ];
  const bodyRows = names.map((rowName, rowIndex) => {
    const cells = names.map((colName, colIndex) => {
      if (colIndex <= rowIndex) {
        return '<td class="va-empty-cell">·</td>';
      }
      const entry = contrastFor(contrast, theme.id, rowName, colName);
      if (entry === undefined) {
        return '<td class="va-empty-cell">—</td>';
      }
      return `<td><span class="va-ratio ${contrastTierClass(entry.ratio)}">${entry.ratio.toFixed(2)}</span></td>`;
    });
    return [
      '<tr>',
      `<th scope="row" class="va-row-head">${escapeHtmlText(shortTokenName(rowName))}</th>`,
      ...cells,
      '</tr>',
    ].join('');
  });
  return [
    '<table class="va-table va-matrix">',
    `<thead><tr>${headCells.join('')}</tr></thead>`,
    `<tbody>${bodyRows.join('')}</tbody>`,
    '</table>',
  ].join('');
}

function serializeBodyHtml(payload: DesignTokensPayload): string {
  const sections: string[] = [];
  sections.push(`<h1>${escapeHtmlText(payload.title)}</h1>`);
  sections.push(
    `<p class="va-source">source: ${escapeHtmlText(payload.source)} · digest: <code>${escapeHtmlText(payload.digest)}</code></p>`,
  );
  sections.push('<h2>Brand tokens</h2>');
  sections.push(
    `<ul class="va-grid">${payload.brand.map(swatchCard).join('')}</ul>`,
  );
  sections.push('<h2>Motion tokens</h2>');
  sections.push(
    tokenTable('Theme-independent timing and easing', payload.motion, false),
  );
  for (const theme of payload.themes) {
    sections.push(`<h2>Semantic tokens — ${escapeHtmlText(theme.id)}</h2>`);
    sections.push(
      tokenTable(`Theme "${theme.id}" color tokens`, theme.tokens, true),
    );
    sections.push('<h3>Contrast matrix (WCAG 2.2 ratio)</h3>');
    sections.push(contrastMatrix(theme, payload.contrast));
  }
  sections.push(
    '<p class="va-legend">Ratio tiers: ≥7 AAA · ≥4.5 AA · ≥3 AA large / UI components · &lt;3 fail. Brand tokens are excluded from the matrix: they are product identity, not accessibility-verified component colors.</p>',
  );
  return `<main class="va-tokens">${sections.join('\n')}</main>`;
}

function serializeDocument(
  payload: DesignTokensPayload,
  context: RenderContext,
): string {
  const metadata: EmbeddedMetadata = {
    schema_version: context.schemaVersion,
    artifact_type: context.artifactType,
    generator: GENERATOR_NAME,
    generator_version: context.generatorVersion,
    payload_schema_version: context.payloadSchemaVersion,
  };
  return renderStandaloneHtml({
    title: context.artifactTitle,
    metadata,
    payload,
    styles: STYLE_CSS,
    runtimeScript: 'void 0;',
    bodyHtml: serializeBodyHtml(payload),
  });
}

export const designTokensHtmlRenderer: Renderer = {
  typeId: 'design-tokens',
  formatId: 'html',
  render(payload: unknown, context: RenderContext): Promise<RenderedOutput> {
    try {
      const parsed = parseDesignTokensPayload(payload);
      const document = serializeDocument(parsed, context);
      return Promise.resolve({
        formatId: 'html',
        bytes: new TextEncoder().encode(document),
        sidecarPatch: {},
      });
    } catch (error) {
      if (error instanceof ArtifactError) {
        throw error;
      }
      throw new ArtifactError(
        `design-tokens render failed: ${errorMessage(error)}`,
      );
    }
  },
};
