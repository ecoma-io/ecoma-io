import { JSDOM, VirtualConsole } from 'jsdom';
import { describe, expect, it } from 'vitest';

import type { RenderContext } from '../domain/types';
import {
  domainModelArtifactType,
  parseDomainModelPayload,
} from '../domain/types/domain-model';
import { domainModelHtmlRenderer } from './domain-model-html';

const RENDER_CONTEXT: RenderContext = {
  artifactType: 'domain-model',
  artifactTitle: 'Identity Domain Model',
  schemaVersion: 1,
  payloadSchemaVersion: 1,
  generatorVersion: '0.4.0',
  workspaceRoot: '/workspace',
};

const PAYLOAD = parseDomainModelPayload(domainModelArtifactType.fixtures[0]);

async function renderHtml(payload: unknown = PAYLOAD): Promise<string> {
  const rendered = await domainModelHtmlRenderer.render(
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

describe('domain-model html renderer determinism', () => {
  it('produces byte-identical output for the same payload', async () => {
    const first = await domainModelHtmlRenderer.render(PAYLOAD, RENDER_CONTEXT);
    const second = await domainModelHtmlRenderer.render(
      PAYLOAD,
      RENDER_CONTEXT,
    );
    expect(Buffer.from(first.bytes).equals(Buffer.from(second.bytes))).toBe(
      true,
    );
  });
});

describe('domain-model html renderer aggregate grouping', () => {
  it('renders each aggregate as a boundary labelled with its name', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const boundaries = dom.window.document.querySelectorAll('g.va-boundary');
    expect(boundaries).toHaveLength(1);
    expect(boundaries[0]?.querySelector('text')?.textContent).toBe('Session');
  });

  it('renders aggregate members as nodes and the aggregate itself only as a boundary', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const document = dom.window.document;
    const ids = Array.from(document.querySelectorAll('g.va-node')).map((node) =>
      node.getAttribute('data-node-id'),
    );
    expect(ids).toEqual([
      'credential',
      'session-policy',
      'session-store',
      'session-token',
      'session-started',
    ]);
    expect(ids).not.toContain('session');
    expect(
      document.querySelector('g.va-node[data-node-id="session"]'),
    ).toBeNull();
  });

  it('marks emitting relationships as asynchronous edges', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const document = dom.window.document;
    expect(document.querySelectorAll('path.va-edge')).toHaveLength(5);
    expect(document.querySelectorAll('path.va-edge-async')).toHaveLength(1);
    expect(document.querySelectorAll('text.va-edge-label')).toHaveLength(0);
  });
});

describe('domain-model html renderer toolbar', () => {
  it('offers a kind toggle per element kind and the aggregate hint', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const document = dom.window.document;
    const kinds = Array.from(
      document.querySelectorAll('[data-kind-toggle]'),
    ).map((toggle) => toggle.getAttribute('data-kind-toggle'));
    expect(kinds).toEqual([
      'aggregate',
      'domain-event',
      'entity',
      'policy',
      'port',
      'value-object',
    ]);
    expect(document.querySelector('.va-legend')?.textContent).toContain(
      'boundary = aggregate',
    );
  });
});

describe('domain-model html renderer runtime', () => {
  it('counts the model elements and opens the drawer with identity meta', async () => {
    const html = await renderHtml();
    const { dom, document, pageErrors } = openDocument(html);
    expect(document.getElementById('va-count')?.textContent).toBe(
      '5 of 5 elements',
    );
    const node = document.querySelector(
      'g.va-node[data-node-id="session-token"]',
    );
    node?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    expect(document.querySelector('#va-drawer-title')?.textContent).toBe(
      'SessionToken',
    );
    const meta = document.querySelector(
      '[data-drawer-field="meta"]',
    )?.textContent;
    expect(meta).toContain('Aggregate: session');
    expect(pageErrors).toEqual([]);
  });

  it('dims member nodes together with loose nodes on search', async () => {
    const html = await renderHtml();
    const { dom, document, pageErrors } = openDocument(html);
    const search = document.getElementById('va-search') as HTMLInputElement;
    search.value = 'credential';
    search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    expect(document.getElementById('va-count')?.textContent).toBe(
      '1 of 5 elements',
    );
    expect(pageErrors).toEqual([]);
  });
});
