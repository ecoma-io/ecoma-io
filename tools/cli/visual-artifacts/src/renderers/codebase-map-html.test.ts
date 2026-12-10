import { JSDOM, VirtualConsole } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { CANONICAL_CSP } from '../domain/html';
import { ArtifactError } from '../domain/errors';
import type { RenderContext } from '../domain/types';
import { codebaseMapHtmlRenderer } from './codebase-map-html';

const RENDER_CONTEXT: RenderContext = {
  artifactType: 'codebase-map',
  artifactTitle: 'Ecoma Workspace Project Graph',
  schemaVersion: 1,
  payloadSchemaVersion: 2,
  generatorVersion: '0.1.0',
  workspaceRoot: '/workspace',
};

const PAYLOAD = {
  title: 'Ecoma Workspace Project Graph',
  nodes: [
    {
      id: 'ui-badge',
      label: 'ui-badge',
      kind: 'lib',
      group: 'libs/ui/primitives',
      description: 'Non-interactive status badge rendered as a styled span.',
    },
    {
      id: 'home-site',
      label: 'home-site',
      kind: 'app',
      group: 'apps/webs',
      description: 'Public marketing site of Ecoma.',
    },
  ],
  edges: [{ from: 'home-site', to: 'ui-badge', kind: 'static' }],
  layout: {
    algorithm: 'elk-layered',
    options: { 'elk.direction': 'RIGHT' },
  },
};

async function renderHtml(
  payload: unknown,
  context = RENDER_CONTEXT,
): Promise<string> {
  const rendered = await codebaseMapHtmlRenderer.render(payload, context);
  expect(rendered.formatId).toBe('html');
  expect(rendered.sidecarPatch).toEqual({});
  return new TextDecoder().decode(rendered.bytes);
}

function readJsonBlock(html: string, id: string): unknown {
  const dom = new JSDOM(html);
  const element = dom.window.document.querySelector(
    `script[type="application/json"][id="${id}"]`,
  );
  expect(element).not.toBeNull();
  return JSON.parse(element?.textContent ?? '');
}

describe('codebase-map html renderer determinism', () => {
  it('produces byte-identical output for the same payload', async () => {
    const first = await codebaseMapHtmlRenderer.render(PAYLOAD, RENDER_CONTEXT);
    const second = await codebaseMapHtmlRenderer.render(
      PAYLOAD,
      RENDER_CONTEXT,
    );
    expect(Buffer.from(first.bytes).equals(Buffer.from(second.bytes))).toBe(
      true,
    );
  });
});

describe('codebase-map html renderer document structure', () => {
  it('embeds the expected metadata block', async () => {
    const html = await renderHtml(PAYLOAD);
    expect(readJsonBlock(html, 'va-metadata')).toEqual({
      schema_version: 1,
      artifact_type: 'codebase-map',
      generator: 'visual-artifacts',
      generator_version: '0.1.0',
      payload_schema_version: 2,
    });
  });

  it('carries the canonical CSP meta verbatim', async () => {
    const html = await renderHtml(PAYLOAD);
    const dom = new JSDOM(html);
    const meta = dom.window.document.querySelector(
      'meta[http-equiv="Content-Security-Policy"]',
    );
    expect(meta?.getAttribute('content')).toBe(CANONICAL_CSP);
  });

  it('uses the payload title as the document title', async () => {
    const html = await renderHtml(PAYLOAD);
    const dom = new JSDOM(html);
    expect(dom.window.document.title).toBe('Ecoma Workspace Project Graph');
  });

  it('merges pre-computed positions into the embedded payload nodes', async () => {
    const html = await renderHtml(PAYLOAD);
    const payload = readJsonBlock(html, 'va-payload') as {
      nodes: {
        id: string;
        x: number;
        y: number;
        width: number;
        height: number;
      }[];
    };
    expect(payload.nodes).toHaveLength(2);
    for (const node of payload.nodes) {
      expect(typeof node.x).toBe('number');
      expect(typeof node.y).toBe('number');
      expect(node.width).toBeGreaterThan(0);
      expect(node.height).toBeGreaterThan(0);
    }
  });
});

describe('codebase-map html renderer escaping', () => {
  it('escapes the payload so a </script> inside content cannot break out', async () => {
    const hostilePayload = {
      ...PAYLOAD,
      nodes: [
        {
          id: 'evil',
          label: 'evil',
          kind: 'lib',
          group: 'libs',
          description: '</script><script>alert(1)<</script> & "quotes"  ',
        },
      ],
      edges: [],
    };
    const html = await renderHtml(hostilePayload);
    const payloadBlock = html.slice(
      html.indexOf('id="va-payload"'),
      html.indexOf('</script>', html.indexOf('id="va-payload"')),
    );
    expect(payloadBlock).not.toContain('</script>');
    expect(payloadBlock).toContain('\\u003c');
    expect(readJsonBlock(html, 'va-payload')).toMatchObject({
      nodes: [
        {
          id: 'evil',
          description: '</script><script>alert(1)<</script> & "quotes"  ',
        },
      ],
    });
  });

  it('escapes the artifact title as HTML text', async () => {
    const html = await renderHtml(
      { ...PAYLOAD, title: 'A < B & C' },
      { ...RENDER_CONTEXT, artifactTitle: 'A < B & C' },
    );
    expect(html).toContain('<title>A &lt; B &amp; C</title>');
  });
});

describe('codebase-map html renderer empty state', () => {
  it('renders the empty-state message for a payload without nodes', async () => {
    const html = await renderHtml({
      ...PAYLOAD,
      nodes: [],
      edges: [],
    });
    expect(html).toContain('No projects to display.');
    expect(readJsonBlock(html, 'va-payload')).toMatchObject({ nodes: [] });
  });
});

describe('codebase-map html renderer executing runtime', () => {
  it('builds the toolbar and graph, opens the drawer on a node click and reports no page errors', async () => {
    const html = await renderHtml(PAYLOAD);
    const pageErrors: unknown[] = [];
    const virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', (error: unknown) => {
      pageErrors.push(error);
    });
    const dom = new JSDOM(html, {
      runScripts: 'dangerously',
      virtualConsole,
    });
    const document = dom.window.document;
    expect(document.querySelector('.va-toolbar')).not.toBeNull();
    expect(document.querySelector('.va-search')).not.toBeNull();
    expect(document.querySelector('.va-count')?.textContent).toBe(
      '2 of 2 projects',
    );
    expect(document.querySelectorAll('g.va-node')).toHaveLength(2);
    expect(document.querySelectorAll('path.va-edge')).toHaveLength(1);
    const drawer = document.querySelector<HTMLElement>('aside.va-drawer');
    expect(drawer).not.toBeNull();
    expect(drawer?.hidden).toBe(true);
    const firstNode = document.querySelector('g.va-node');
    expect(firstNode).not.toBeNull();
    firstNode?.dispatchEvent(
      new dom.window.MouseEvent('click', { bubbles: true }),
    );
    expect(drawer?.hidden).toBe(false);
    expect(document.querySelector('.va-drawer h2')?.textContent).toBe(
      'ui-badge',
    );
    expect(
      document.querySelector('.va-node-selected')?.getAttribute('class'),
    ).toContain('va-node-selected');
    expect(pageErrors).toEqual([]);
  });
});

describe('codebase-map html renderer failure contract', () => {
  it('wraps layout failures for edges to unknown nodes in an ArtifactError', async () => {
    const brokenPayload = {
      ...PAYLOAD,
      edges: [{ from: 'home-site', to: 'ghost', kind: 'static' }],
    };
    await expect(
      codebaseMapHtmlRenderer.render(brokenPayload, RENDER_CONTEXT),
    ).rejects.toThrow(ArtifactError);
    await expect(
      codebaseMapHtmlRenderer.render(brokenPayload, RENDER_CONTEXT),
    ).rejects.toThrow(/graph layout failed/u);
  });

  it('rejects a payload that violates the codebase-map schema', async () => {
    await expect(
      codebaseMapHtmlRenderer.render({ title: '' }, RENDER_CONTEXT),
    ).rejects.toThrow(ArtifactError);
  });
});

const V2_PAYLOAD = {
  title: 'Subsystem map',
  nodes: [
    {
      id: 'api-gateway',
      label: 'api-gateway',
      kind: 'app',
      group: 'apps/services',
      description: 'Front door.',
      sublabel: 'Go HTTP',
      tag: 'owns authn',
    },
    {
      id: 'user-store',
      label: 'user-store',
      kind: 'infra',
      group: 'infras',
      description: 'Postgres.',
    },
    {
      id: 'devtools',
      label: 'devtools',
      kind: 'tool',
      group: 'tools/cli',
      description: 'CLI tools.',
    },
  ],
  edges: [
    {
      from: 'api-gateway',
      to: 'user-store',
      kind: 'static',
      label: 'sql over pgbouncer',
      variant: 'emphasis',
    },
    {
      from: 'api-gateway',
      to: 'devtools',
      kind: 'implicit',
      variant: 'control',
    },
    { from: 'user-store', to: 'devtools', kind: 'implicit', variant: 'async' },
  ],
  boundaries: [
    {
      id: 'platform-core',
      label: 'Platform core',
      wraps: ['api-gateway', 'user-store'],
    },
  ],
  layout: {
    algorithm: 'elk-layered',
    options: { 'elk.direction': 'RIGHT' },
  },
};

function renderV2Dom(html: string): JSDOM {
  return new JSDOM(html, { runScripts: 'dangerously' });
}

describe('codebase-map html renderer v2 boundaries', () => {
  it('renders labeled boundary regions behind the nodes', async () => {
    const html = await renderHtml(V2_PAYLOAD);
    const dom = renderV2Dom(html);
    const document = dom.window.document;
    const regions = document.querySelectorAll('g.va-boundary');
    expect(regions).toHaveLength(1);
    const rect = regions[0]?.querySelector('rect');
    expect(Number(rect?.getAttribute('width'))).toBeGreaterThan(0);
    expect(Number(rect?.getAttribute('height'))).toBeGreaterThan(0);
    expect(regions[0]?.querySelector('text')?.textContent).toBe(
      'Platform core',
    );
    const world = document.querySelectorAll('#va-root svg > g')[0];
    expect(world?.firstChild?.nodeName).toBe('g');
    const boundaryRect = regions[0]?.querySelector('rect');
    const firstNodeRect = document.querySelector('g.va-node rect');
    expect(document.querySelectorAll('g.va-node')).toHaveLength(3);
    expect(boundaryRect).not.toBeNull();
    expect(firstNodeRect).not.toBeNull();
    const payload = readJsonBlock(html, 'va-payload') as {
      boundaries?: {
        id: string;
        x: number;
        y: number;
        width: number;
        height: number;
      }[];
      nodes: { id: string; x: number }[];
    };
    expect(payload.boundaries).toHaveLength(1);
    const boundary = payload.boundaries?.[0];
    expect(boundary?.id).toBe('platform-core');
    for (const node of payload.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
    }
  });

  it('renders the sublabel as a second line inside the node box', async () => {
    const html = await renderHtml(V2_PAYLOAD);
    const dom = renderV2Dom(html);
    const sublabels = dom.window.document.querySelectorAll(
      'text.va-node-sublabel',
    );
    expect(sublabels).toHaveLength(1);
    expect(sublabels[0]?.textContent).toBe('Go HTTP');
    const payload = readJsonBlock(html, 'va-payload') as {
      nodes: { id: string; sublabel?: string; y: number; height: number }[];
    };
    const withSublabel = payload.nodes.find(
      (node) => node.id === 'api-gateway',
    );
    const withoutSublabel = payload.nodes.find(
      (node) => node.id === 'user-store',
    );
    expect(withSublabel?.height).toBeGreaterThan(withoutSublabel?.height ?? 0);
  });

  it('produces byte-identical output for the same v2 payload', async () => {
    const first = await codebaseMapHtmlRenderer.render(
      V2_PAYLOAD,
      RENDER_CONTEXT,
    );
    const second = await codebaseMapHtmlRenderer.render(
      V2_PAYLOAD,
      RENDER_CONTEXT,
    );
    expect(Buffer.from(first.bytes).equals(Buffer.from(second.bytes))).toBe(
      true,
    );
  });

  it('rejects a boundary that wraps an unknown node', async () => {
    const brokenPayload = {
      ...V2_PAYLOAD,
      boundaries: [
        { id: 'broken', label: 'Broken', wraps: ['api-gateway', 'ghost'] },
      ],
    };
    await expect(
      codebaseMapHtmlRenderer.render(brokenPayload, RENDER_CONTEXT),
    ).rejects.toThrow(/wraps unknown node "ghost"/u);
  });
});

describe('codebase-map html renderer edge variants and labels', () => {
  it('applies one class per edge variant and keeps the kind class', async () => {
    const html = await renderHtml(V2_PAYLOAD);
    const dom = renderV2Dom(html);
    const document = dom.window.document;
    const emphasis = document.querySelector('path.va-edge-emphasis');
    const asyncEdge = document.querySelector('path.va-edge-async');
    const control = document.querySelector('path.va-edge-control');
    expect(emphasis?.getAttribute('class')).toBe(
      'va-edge va-edge-static va-edge-emphasis',
    );
    expect(asyncEdge?.getAttribute('class')).toBe(
      'va-edge va-edge-implicit va-edge-async',
    );
    expect(control?.getAttribute('class')).toBe(
      'va-edge va-edge-implicit va-edge-control',
    );
    expect(document.querySelectorAll('path.va-edge')).toHaveLength(3);
  });

  it('renders the edge label at the edge midpoint with a halo class', async () => {
    const html = await renderHtml(V2_PAYLOAD);
    const dom = renderV2Dom(html);
    const document = dom.window.document;
    const labels = document.querySelectorAll('text.va-edge-label');
    expect(labels).toHaveLength(1);
    expect(labels[0]?.textContent).toBe('sql over pgbouncer');
    const payload = readJsonBlock(html, 'va-payload') as {
      nodes: {
        id: string;
        x: number;
        y: number;
        width: number;
        height: number;
      }[];
    };
    const from = payload.nodes.find((node) => node.id === 'api-gateway');
    const to = payload.nodes.find((node) => node.id === 'user-store');
    expect(from).toBeDefined();
    expect(to).toBeDefined();
    const expectedX =
      ((from?.x ?? 0) +
        (from?.width ?? 0) / 2 +
        ((to?.x ?? 0) + (to?.width ?? 0) / 2)) /
      2;
    const expectedY =
      ((from?.y ?? 0) +
        (from?.height ?? 0) / 2 +
        ((to?.y ?? 0) + (to?.height ?? 0) / 2)) /
      2;
    expect(Number(labels[0]?.getAttribute('x'))).toBeCloseTo(expectedX, 5);
    expect(Number(labels[0]?.getAttribute('y'))).toBeCloseTo(expectedY, 5);
  });
});

describe('codebase-map html renderer legend and drawer v2', () => {
  it('adds variant meanings and a boundary hint to the legend for v2 payloads', async () => {
    const html = await renderHtml(V2_PAYLOAD);
    const dom = renderV2Dom(html);
    const legend = dom.window.document.querySelector('.va-legend');
    expect(legend?.textContent).toContain('emphasis = primary path');
    expect(legend?.textContent).toContain('async = non-blocking');
    expect(legend?.textContent).toContain('control = configuration');
    expect(legend?.textContent).toContain('boundary = subsystem');
    expect(
      dom.window.document.querySelectorAll('.va-legend-line'),
    ).toHaveLength(3);
    expect(
      dom.window.document.querySelectorAll('.va-legend-boundary'),
    ).toHaveLength(1);
  });

  it('keeps the legend free of variant and boundary items for v1 payloads', async () => {
    const html = await renderHtml(PAYLOAD);
    const dom = renderV2Dom(html);
    const document = dom.window.document;
    const legend = document.querySelector('.va-legend');
    expect(legend?.textContent).not.toContain('emphasis');
    expect(legend?.textContent).not.toContain('boundary = subsystem');
    expect(document.querySelectorAll('g.va-boundary')).toHaveLength(0);
    expect(document.querySelectorAll('text.va-node-sublabel')).toHaveLength(0);
    expect(document.querySelectorAll('text.va-edge-label')).toHaveLength(0);
  });

  it('shows sublabel and tag lines in the drawer when present', async () => {
    const html = await renderHtml(V2_PAYLOAD);
    const dom = renderV2Dom(html);
    const document = dom.window.document;
    const nodes = document.querySelectorAll('g.va-node');
    expect(nodes).toHaveLength(3);
    nodes[0]?.dispatchEvent(
      new dom.window.MouseEvent('click', { bubbles: true }),
    );
    const texts = Array.from(
      document.querySelectorAll('aside.va-drawer p'),
    ).map((p) => p.textContent);
    expect(texts).toContain('Sublabel: Go HTTP');
    expect(texts).toContain('Tag: owns authn');
    expect(document.querySelectorAll('aside.va-drawer p[hidden]')).toHaveLength(
      0,
    );
    nodes[1]?.dispatchEvent(
      new dom.window.MouseEvent('click', { bubbles: true }),
    );
    const hiddenTexts = Array.from(
      document.querySelectorAll<HTMLElement>('aside.va-drawer p'),
    )
      .filter((p) => p.hidden)
      .map((p) => p.textContent);
    expect(hiddenTexts).toEqual(['', '']);
  });
});
