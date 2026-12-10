import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { CANONICAL_CSP } from '../domain/html';
import { ArtifactError } from '../domain/errors';
import type { RenderContext } from '../domain/types';
import type {
  DesignTokenEntry,
  DesignTokensPayload,
} from '../domain/types/design-tokens';
import { designTokensArtifactType } from '../domain/types/design-tokens';
import { designTokensHtmlRenderer } from './design-tokens-html';

const CONTEXT: RenderContext = {
  artifactType: 'design-tokens',
  artifactTitle: 'UI Foundation Design Tokens',
  schemaVersion: 1,
  payloadSchemaVersion: 1,
  generatorVersion: '0.4.0',
  workspaceRoot: '/workspace',
};

const PAYLOAD = designTokensArtifactType.fixtures[0] as DesignTokensPayload;
const BRAND = PAYLOAD.brand[0] as DesignTokenEntry;

async function render(payload: unknown): Promise<Document> {
  const output = await designTokensHtmlRenderer.render(payload, CONTEXT);
  return new JSDOM(new TextDecoder().decode(output.bytes)).window.document;
}

describe('design-tokens html renderer document contract', () => {
  it('embeds the canonical CSP in the document head', async () => {
    const document = await render(PAYLOAD);
    const meta = document.querySelector(
      'meta[http-equiv="Content-Security-Policy"]',
    );
    expect(meta?.getAttribute('content')).toBe(CANONICAL_CSP);
    const head = meta?.parentElement;
    expect(head?.tagName).toBe('HEAD');
  });

  it('embeds metadata and payload JSON blocks', async () => {
    const document = await render(PAYLOAD);
    const metadata = JSON.parse(
      document.getElementById('va-metadata')?.textContent ?? '',
    ) as Record<string, unknown>;
    expect(metadata).toEqual({
      schema_version: 1,
      artifact_type: 'design-tokens',
      generator: 'visual-artifacts',
      generator_version: '0.4.0',
      payload_schema_version: 1,
    });
    const embedded = JSON.parse(
      document.getElementById('va-payload')?.textContent ?? '',
    ) as DesignTokensPayload;
    expect(embedded).toEqual(PAYLOAD);
  });

  it('renders the source and digest line', async () => {
    const document = await render(PAYLOAD);
    expect(document.querySelector('.va-source')?.textContent).toContain(
      'libs/foundation/ui-foundation/src/styles/tokens.css',
    );
    expect(document.querySelector('.va-source')?.textContent).toContain(
      PAYLOAD.digest,
    );
  });
});

describe('design-tokens html renderer sections', () => {
  it('renders brand tokens as swatch cards', async () => {
    const document = await render(PAYLOAD);
    const card = document.querySelector('.va-grid .va-card');
    expect(card).not.toBeNull();
    const swatch = card?.querySelector('.va-swatch');
    expect(swatch?.getAttribute('style')).toBe(`background:${BRAND.value}`);
    expect(card?.querySelector('.va-name')?.textContent).toBe(BRAND.name);
  });

  it('renders motion tokens as a name and value table', async () => {
    const document = await render(PAYLOAD);
    const motionRow = Array.from(
      document.querySelectorAll('.va-table tbody tr'),
    ).find((row) => row.textContent.includes('--ecoma-duration-standard'));
    expect(motionRow?.textContent).toContain('150ms');
  });

  it('renders a swatch column for theme token tables', async () => {
    const document = await render(PAYLOAD);
    const lightHeading = Array.from(document.querySelectorAll('h2')).find(
      (heading) => heading.textContent === 'Semantic tokens — light',
    );
    expect(lightHeading).not.toBeNull();
    const mini = document.querySelector('.va-mini');
    expect(mini?.getAttribute('style')).toBe(
      `background:${PAYLOAD.themes[0]?.tokens[0]?.value}`,
    );
  });

  it('renders upper-triangle contrast cells with WCAG tier styling', async () => {
    const document = await render(PAYLOAD);
    const matrices = document.querySelectorAll('.va-matrix');
    expect(matrices).toHaveLength(2);
    const light = matrices[0];
    const dark = matrices[1];
    expect(light?.querySelector('.va-ratio-aaa')?.textContent).toBe('17.19');
    expect(dark?.querySelector('.va-ratio-fail')?.textContent).toBe('2.50');
    const firstRow = light?.querySelector('tbody tr');
    expect(firstRow?.querySelectorAll('td')[0]?.textContent).toBe('·');
  });

  it('keeps brand tokens out of the contrast matrix', async () => {
    const document = await render(PAYLOAD);
    const legend = Array.from(document.querySelectorAll('.va-legend')).at(-1);
    expect(legend?.textContent).toContain('Brand tokens are excluded');
    const matrixText = document.querySelector('.va-matrix')?.textContent ?? '';
    expect(matrixText).not.toContain('--ecoma-brand-primary');
  });
});

describe('design-tokens html renderer behavior', () => {
  it('escapes payload values into attributes and text', async () => {
    const hostile: DesignTokensPayload = {
      ...PAYLOAD,
      brand: [
        {
          name: '--ecoma-brand-primary',
          value: 'red"><script>alert(1)</script>',
        },
      ],
    };
    const document = await render(hostile);
    const swatch = document.querySelector('.va-swatch');
    expect(swatch?.getAttribute('style')).toBe(
      'background:red"><script>alert(1)</script>',
    );
    expect(document.querySelectorAll('script')).toHaveLength(3);
  });

  it('is deterministic for the same payload', async () => {
    const first = await designTokensHtmlRenderer.render(PAYLOAD, CONTEXT);
    const second = await designTokensHtmlRenderer.render(PAYLOAD, CONTEXT);
    expect(Buffer.from(first.bytes).equals(Buffer.from(second.bytes))).toBe(
      true,
    );
  });

  it('rejects a payload that fails its schema', () => {
    expect(() =>
      designTokensHtmlRenderer.render({ title: 'broken' }, CONTEXT),
    ).toThrow(ArtifactError);
  });
});
