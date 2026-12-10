import { JSDOM, VirtualConsole } from 'jsdom';
import { describe, expect, it } from 'vitest';

import type { RenderContext } from '../domain/types';
import {
  contextMapArtifactType,
  parseContextMapPayload,
} from '../domain/types/context-map';
import { contextMapHtmlRenderer } from './context-map-html';

const RENDER_CONTEXT: RenderContext = {
  artifactType: 'context-map',
  artifactTitle: 'Ecoma Bounded Context Map',
  schemaVersion: 1,
  payloadSchemaVersion: 1,
  generatorVersion: '0.4.0',
  workspaceRoot: '/workspace',
};

const PAYLOAD = parseContextMapPayload(contextMapArtifactType.fixtures[0]);

async function renderHtml(payload: unknown = PAYLOAD): Promise<string> {
  const rendered = await contextMapHtmlRenderer.render(payload, RENDER_CONTEXT);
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

describe('context-map html renderer determinism', () => {
  it('produces byte-identical output for the same payload', async () => {
    const first = await contextMapHtmlRenderer.render(PAYLOAD, RENDER_CONTEXT);
    const second = await contextMapHtmlRenderer.render(PAYLOAD, RENDER_CONTEXT);
    expect(Buffer.from(first.bytes).equals(Buffer.from(second.bytes))).toBe(
      true,
    );
  });
});

describe('context-map html renderer document structure', () => {
  it('uses the payload title as the document and scene title', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    expect(dom.window.document.title).toBe('Ecoma Bounded Context Map');
    const section = dom.window.document.querySelector('section.va-view');
    expect(section?.getAttribute('aria-label')).toBe(
      'Ecoma Bounded Context Map',
    );
    expect(dom.window.document.querySelector('h2')?.textContent).toBe(
      'Ecoma Bounded Context Map',
    );
  });

  it('renders one node per context and one labelled edge per relationship', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const document = dom.window.document;
    const nodes = Array.from(document.querySelectorAll('g.va-node')).map(
      (node) => node.getAttribute('data-node-id'),
    );
    expect(nodes).toEqual([
      'identity',
      'knowledge',
      'visual-artifacts',
      'consoles',
    ]);
    expect(document.querySelectorAll('path.va-edge')).toHaveLength(3);
    const labels = Array.from(
      document.querySelectorAll('text.va-edge-label'),
    ).map((label) => label.textContent);
    expect(labels).toEqual([
      'evidence links (Customer / supplier)',
      'sessions (Open host service)',
      'artifact registry (Published language)',
    ]);
  });

  it('classifies unclassified contexts as Unclassified', async () => {
    const html = await renderHtml({
      title: 'Sparse',
      contexts: [{ id: 'misc', name: 'Misc' }],
      relationships: [],
    });
    const dom = new JSDOM(html);
    const node = dom.window.document.querySelector('g.va-node');
    expect(node?.getAttribute('data-kind')).toBe('context');
  });
});

describe('context-map html renderer toolbar', () => {
  it('lists the domain classifications as toggles and the shared kernel hint', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const document = dom.window.document;
    const kinds = Array.from(
      document.querySelectorAll('[data-kind-toggle]'),
    ).map((toggle) => toggle.getAttribute('data-kind-toggle'));
    expect(kinds).toEqual(['core', 'generic', 'supporting']);
    expect(document.querySelector('.va-legend')?.textContent).toContain(
      'shared kernel',
    );
    expect(document.querySelectorAll('.va-legend-line-emphasis')).toHaveLength(
      1,
    );
  });
});

describe('context-map html renderer runtime', () => {
  it('counts the contexts, dims on search and fills the drawer with owner meta', async () => {
    const html = await renderHtml();
    const { dom, document, pageErrors } = openDocument(html);
    expect(document.getElementById('va-count')?.textContent).toBe(
      '4 of 4 elements',
    );
    const search = document.getElementById('va-search') as HTMLInputElement;
    search.value = 'knowledge';
    search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    expect(document.getElementById('va-count')?.textContent).toBe(
      '1 of 4 elements',
    );
    const dimmed = Array.from(
      document.querySelectorAll('g.va-node.va-node-dim'),
    ).map((node) => node.getAttribute('data-node-id'));
    expect(dimmed).not.toContain('knowledge');
    expect(dimmed).toContain('identity');
    const node = document.querySelector('g.va-node[data-node-id="knowledge"]');
    node?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    const drawer = document.querySelector<HTMLElement>('aside.va-drawer');
    expect(drawer?.hidden).toBe(false);
    expect(document.querySelector('#va-drawer-title')?.textContent).toBe(
      'Knowledge',
    );
    const meta = document.querySelector(
      '[data-drawer-field="meta"]',
    )?.textContent;
    expect(meta).toContain('Owner: platform team');
    expect(meta).toContain('Classification: supporting');
    expect(pageErrors).toEqual([]);
  });
});

describe('context-map html renderer failure contract', () => {
  it('rejects a payload that violates the context-map schema', async () => {
    await expect(
      contextMapHtmlRenderer.render(
        { title: '', contexts: [] },
        RENDER_CONTEXT,
      ),
    ).rejects.toThrow(/does not match its schema/u);
  });
});
