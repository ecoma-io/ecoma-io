import { JSDOM, VirtualConsole } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { ArtifactError } from '../domain/errors';
import type { RenderContext } from '../domain/types';
import {
  architectureMapArtifactType,
  parseArchitectureMapPayload,
  type ArchitectureMapPayload,
} from '../domain/types/architecture-map';
import { architectureMapHtmlRenderer } from './architecture-map-html';

const RENDER_CONTEXT: RenderContext = {
  artifactType: 'architecture-map',
  artifactTitle: 'Ecoma Platform Architecture',
  schemaVersion: 1,
  payloadSchemaVersion: 1,
  generatorVersion: '0.4.0',
  workspaceRoot: '/workspace',
};

const PAYLOAD: ArchitectureMapPayload = parseArchitectureMapPayload(
  architectureMapArtifactType.fixtures[0],
);

async function renderHtml(payload: unknown = PAYLOAD): Promise<string> {
  const rendered = await architectureMapHtmlRenderer.render(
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

describe('architecture-map html renderer determinism', () => {
  it('produces byte-identical output for the same payload', async () => {
    const first = await architectureMapHtmlRenderer.render(
      PAYLOAD,
      RENDER_CONTEXT,
    );
    const second = await architectureMapHtmlRenderer.render(
      PAYLOAD,
      RENDER_CONTEXT,
    );
    expect(Buffer.from(first.bytes).equals(Buffer.from(second.bytes))).toBe(
      true,
    );
  });
});

describe('architecture-map html renderer document structure', () => {
  it('embeds the metadata and payload blocks', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const metadata = dom.window.document.querySelector(
      'script[type="application/json"][id="va-metadata"]',
    );
    expect(JSON.parse(metadata?.textContent ?? '')).toMatchObject({
      schema_version: 1,
      artifact_type: 'architecture-map',
      payload_schema_version: 1,
    });
    const payload = dom.window.document.querySelector(
      'script[type="application/json"][id="va-payload"]',
    );
    expect(JSON.parse(payload?.textContent ?? '')).toMatchObject({
      title: 'Ecoma Platform Architecture',
    });
  });

  it('renders one section per declared view', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const sections = dom.window.document.querySelectorAll('section.va-view');
    expect(sections).toHaveLength(3);
    expect(sections[0]?.getAttribute('aria-label')).toBe('Landscape');
    expect(sections[1]?.getAttribute('aria-label')).toBe('Container view');
    expect(sections[2]?.getAttribute('aria-label')).toBe('Identity scope');
  });

  it('falls back to a single landscape view when no views are declared', async () => {
    const html = await renderHtml({ ...PAYLOAD, views: undefined });
    const dom = new JSDOM(html);
    const sections = dom.window.document.querySelectorAll('section.va-view');
    expect(sections).toHaveLength(1);
    expect(sections[0]?.getAttribute('aria-label')).toBe('Landscape');
  });
});

describe('architecture-map html renderer scenes', () => {
  it('keeps the landscape view to persons and software systems', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const section = dom.window.document.querySelectorAll(
      'section.va-view',
    )[0] as Element;
    const ids = Array.from(section.querySelectorAll('g.va-node')).map((node) =>
      node.getAttribute('data-node-id'),
    );
    expect(ids).toEqual(['consumer', 'ecoma-platform']);
    expect(section.querySelectorAll('g.va-boundary')).toHaveLength(0);
    expect(section.querySelectorAll('path.va-edge')).toHaveLength(0);
  });

  it('renders containers inside the owning system boundary', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const section = dom.window.document.querySelectorAll(
      'section.va-view',
    )[1] as Element;
    const ids = Array.from(section.querySelectorAll('g.va-node')).map((node) =>
      node.getAttribute('data-node-id'),
    );
    expect(ids).toEqual(['consumer', 'console-site', 'id-service']);
    const boundaries = section.querySelectorAll('g.va-boundary');
    expect(boundaries).toHaveLength(1);
    expect(boundaries[0]?.querySelector('text')?.textContent).toBe(
      'Ecoma Platform',
    );
    expect(section.querySelectorAll('path.va-edge')).toHaveLength(2);
    expect(section.querySelectorAll('text.va-edge-label')).toHaveLength(2);
  });

  it('renders only the filtered element set with its aggregate chain', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const section = dom.window.document.querySelectorAll(
      'section.va-view',
    )[2] as Element;
    const ids = Array.from(section.querySelectorAll('g.va-node')).map((node) =>
      node.getAttribute('data-node-id'),
    );
    expect(ids).toEqual(['console-site', 'session-aggregate']);
    expect(ids).not.toContain('consumer');
    expect(section.querySelectorAll('path.va-edge')).toHaveLength(2);
  });

  it('renders deployment nodes with their instance list', async () => {
    const html = await renderHtml({
      ...PAYLOAD,
      views: [
        ...(PAYLOAD.views ?? []),
        { id: 'staging', title: 'Staging', kind: 'deployment' },
      ],
    });
    const dom = new JSDOM(html);
    const section = dom.window.document.querySelectorAll(
      'section.va-view',
    )[3] as Element;
    const node = section.querySelector('g.va-node');
    expect(node?.getAttribute('data-node-id')).toBe('staging-cluster');
    expect(node?.getAttribute('data-kind')).toBe('deployment-node');
    expect(JSON.parse(node?.getAttribute('data-meta') ?? '')).toEqual([
      ['Instance', 'id-service-staging -> id-service'],
    ]);
  });
});

describe('architecture-map html renderer toolbar', () => {
  it('offers kind toggles for every element kind including deployment nodes', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const toggles = dom.window.document.querySelectorAll('[data-kind-toggle]');
    const kinds = Array.from(toggles).map((toggle) =>
      toggle.getAttribute('data-kind-toggle'),
    );
    expect(kinds).toEqual([
      'component',
      'container',
      'deployment-node',
      'person',
      'software-system',
    ]);
  });
});

describe('architecture-map html renderer runtime', () => {
  it('counts every rendered node and opens the drawer on click', async () => {
    const html = await renderHtml();
    const { dom, document, pageErrors } = openDocument(html);
    expect(document.getElementById('va-count')?.textContent).toBe(
      '7 of 7 elements',
    );
    const drawer = document.querySelector<HTMLElement>('aside.va-drawer');
    expect(drawer?.hidden).toBe(true);
    const node = document.querySelector('g.va-node');
    expect(node?.getAttribute('aria-expanded')).toBe('false');
    node?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    expect(drawer?.hidden).toBe(false);
    expect(document.querySelector('#va-drawer-title')?.textContent).toBe(
      'Consumer',
    );
    expect(node?.getAttribute('aria-expanded')).toBe('true');
    expect(pageErrors).toEqual([]);
  });

  it('dims non-matching nodes while searching across scenes', async () => {
    const html = await renderHtml();
    const { dom, document, pageErrors } = openDocument(html);
    const search = document.getElementById('va-search') as HTMLInputElement;
    search.value = 'identity';
    search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    const dimmed = Array.from(
      document.querySelectorAll('g.va-node.va-node-dim'),
    ).map((node) => node.getAttribute('data-node-id'));
    expect(dimmed).not.toContain('id-service');
    expect(dimmed).toContain('consumer');
    expect(pageErrors).toEqual([]);
  });
});

describe('architecture-map html renderer failure contract', () => {
  it('rejects a payload that violates the architecture-map schema', async () => {
    await expect(
      architectureMapHtmlRenderer.render(
        { title: '', elements: [] },
        RENDER_CONTEXT,
      ),
    ).rejects.toThrow(ArtifactError);
    await expect(
      architectureMapHtmlRenderer.render(
        { title: '', elements: [] },
        RENDER_CONTEXT,
      ),
    ).rejects.toThrow(/does not match its schema/u);
  });
});
