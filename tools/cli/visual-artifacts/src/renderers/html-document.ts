import { serializeEmbeddedJson } from '../domain/canonical';
import { CANONICAL_CSP, escapeHtmlAttr, escapeHtmlText } from '../domain/html';
import type { EmbeddedMetadata } from '../domain/types';

export interface StandaloneHtmlParts {
  readonly title: string;
  readonly metadata: EmbeddedMetadata;
  readonly payload: unknown;
  readonly styles: string;
  readonly runtimeScript: string;
  readonly bodyHtml?: string;
  readonly lang?: string;
}

export function renderStandaloneHtml(parts: StandaloneHtmlParts): string {
  const lang = parts.lang ?? 'en';
  return [
    '<!DOCTYPE html>',
    `<html lang="${escapeHtmlAttr(lang)}">`,
    '  <head>',
    '    <meta charset="utf-8" />',
    '    <meta name="viewport" content="width=device-width, initial-scale=1" />',
    `    <meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttr(CANONICAL_CSP)}" />`,
    `    <title>${escapeHtmlText(parts.title)}</title>`,
    '    <script type="application/json" id="va-metadata">',
    `      ${serializeEmbeddedJson(parts.metadata)}`,
    '    </script>',
    '    <style>',
    parts.styles,
    '    </style>',
    '  </head>',
    '  <body>',
    `    ${parts.bodyHtml ?? '<div id="va-root"></div>'}`,
    '    <script type="application/json" id="va-payload">',
    `      ${serializeEmbeddedJson(parts.payload)}`,
    '    </script>',
    '    <script>',
    parts.runtimeScript,
    '    </script>',
    '  </body>',
    '</html>',
    '',
  ].join('\n');
}
