import { JSDOM, VirtualConsole } from 'jsdom';
import { describe, expect, it } from 'vitest';

import type { RenderContext } from '../domain/types';
import {
  knowledgeMapArtifactType,
  parseKnowledgeMapPayload,
} from '../domain/types/knowledge-map';
import { knowledgeMapHtmlRenderer } from './knowledge-map-html';

const RENDER_CONTEXT: RenderContext = {
  artifactType: 'knowledge-map',
  artifactTitle: 'Knowledge graph',
  schemaVersion: 1,
  payloadSchemaVersion: 1,
  generatorVersion: '0.4.0',
  workspaceRoot: '/workspace',
};

const PAYLOAD = parseKnowledgeMapPayload(knowledgeMapArtifactType.fixtures[0]);

async function renderHtml(payload: unknown = PAYLOAD): Promise<string> {
  const rendered = await knowledgeMapHtmlRenderer.render(
    payload,
    RENDER_CONTEXT,
  );
  expect(rendered.formatId).toBe('html');
  expect(rendered.sidecarPatch).toEqual({});
  return new TextDecoder().decode(rendered.bytes);
}

function openDocument(html: string): {
  dom: JSDOM;
  document: Document;
  pageErrors: unknown[];
} {
  const pageErrors: unknown[] = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (error: unknown) => {
    pageErrors.push(error);
  });
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    virtualConsole,
  });
  return { dom, document: dom.window.document, pageErrors };
}

describe('knowledge-map html renderer determinism', () => {
  it('produces byte-identical output for the same payload', async () => {
    const first = await knowledgeMapHtmlRenderer.render(
      PAYLOAD,
      RENDER_CONTEXT,
    );
    const second = await knowledgeMapHtmlRenderer.render(
      PAYLOAD,
      RENDER_CONTEXT,
    );
    expect(Buffer.from(first.bytes).equals(Buffer.from(second.bytes))).toBe(
      true,
    );
  });
});

describe('knowledge-map html renderer context grouping', () => {
  it('renders each context as a boundary labelled with its id', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const boundaries = dom.window.document.querySelectorAll('g.va-boundary');
    expect(boundaries).toHaveLength(1);
    expect(boundaries[0]?.querySelector('text')?.textContent).toBe(
      'visual-artifacts',
    );
  });

  it('renders every knowledge artifact as a node inside its context', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const document = dom.window.document;
    const ids = Array.from(document.querySelectorAll('g.va-node')).map((node) =>
      node.getAttribute('data-node-id'),
    );
    expect(ids).toEqual([
      'visual-artifacts:aggregate:artifact-publication',
      'visual-artifacts:entity:sidecar',
    ]);
    expect(document.querySelectorAll('path.va-edge')).toHaveLength(1);
    expect(
      (document.querySelector('text.va-edge-label')?.textContent ?? '').trim(),
    ).toBe('contains');
  });
});

describe('knowledge-map html renderer toolbar', () => {
  it('offers a kind toggle per artifact kind and the context hint', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const document = dom.window.document;
    const kinds = Array.from(
      document.querySelectorAll('[data-kind-toggle]'),
    ).map((toggle) => toggle.getAttribute('data-kind-toggle'));
    expect(kinds).toEqual(['aggregate', 'entity']);
    expect(document.querySelector('.va-legend')?.textContent).toContain(
      'boundary = bounded context',
    );
  });
});

describe('knowledge-map html renderer runtime', () => {
  it('counts the artifacts and opens the drawer with status and sources', async () => {
    const html = await renderHtml();
    const { dom, document, pageErrors } = openDocument(html);
    expect(document.getElementById('va-count')?.textContent).toBe(
      '2 of 2 elements',
    );
    const node = document.querySelector(
      'g.va-node[data-node-id="visual-artifacts:entity:sidecar"]',
    );
    node?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    expect(document.querySelector('#va-drawer-title')?.textContent).toBe(
      'Sidecar',
    );
    const meta = document.querySelector(
      '[data-drawer-field="meta"]',
    )?.textContent;
    expect(meta).toContain('Status: approved');
    expect(meta).toContain(
      'Sources: tools/cli/visual-artifacts/src/domain/sidecar.ts#buildSidecar',
    );
    expect(pageErrors).toEqual([]);
  });

  it('dims non-matching artifacts on search', async () => {
    const html = await renderHtml();
    const { dom, document, pageErrors } = openDocument(html);
    const search = document.getElementById('va-search') as HTMLInputElement;
    search.value = 'publication';
    search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    expect(document.getElementById('va-count')?.textContent).toBe(
      '1 of 2 elements',
    );
    expect(pageErrors).toEqual([]);
  });
});
