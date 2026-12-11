import { createHash } from 'node:crypto';
import { JSDOM, VirtualConsole } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { CANONICAL_CSP } from '../domain/html';
import { ArtifactError } from '../domain/errors';
import type { RenderContext } from '../domain/types';
import { GENERATOR_VERSION } from '../domain/versions';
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
    expect(
      document.querySelectorAll('g.va-node rect.va-node-ring'),
    ).toHaveLength(2);
    expect(
      document.querySelectorAll('g.va-node rect.va-node-ring-outer'),
    ).toHaveLength(2);
    const drawer = document.querySelector<HTMLElement>('aside.va-drawer');
    expect(drawer).not.toBeNull();
    expect(drawer?.hidden).toBe(true);
    expect(drawer?.getAttribute('aria-labelledby')).toBe('va-drawer-title');
    const firstNode = document.querySelector('g.va-node');
    expect(firstNode).not.toBeNull();
    expect(firstNode?.getAttribute('role')).toBe('button');
    expect(firstNode?.getAttribute('aria-label')).toBe('ui-badge, lib project');
    expect(firstNode?.getAttribute('aria-expanded')).toBe('false');
    expect(firstNode?.getAttribute('aria-controls')).toBe('va-drawer');
    firstNode?.dispatchEvent(
      new dom.window.MouseEvent('click', { bubbles: true }),
    );
    expect(drawer?.hidden).toBe(false);
    expect(document.querySelector('.va-drawer h2')?.textContent).toBe(
      'ui-badge',
    );
    expect(
      document.querySelector('.va-drawer-close')?.getAttribute('aria-label'),
    ).toBe('Close project details');
    expect(
      document.querySelector('.va-node-selected')?.getAttribute('class'),
    ).toContain('va-node-selected');
    expect(firstNode?.getAttribute('aria-expanded')).toBe('true');
    expect(pageErrors).toEqual([]);
  });
});

describe('codebase-map html renderer pointer interaction contract', () => {
  function openArtifact(html: string): {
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

  function pointer(dom: JSDOM, type: string, init: MouseEventInit): MouseEvent {
    return new dom.window.MouseEvent(type, { bubbles: true, ...init });
  }

  it('opens the drawer when a press does not cross the drag threshold', async () => {
    const { dom, document, pageErrors } = openArtifact(
      await renderHtml(PAYLOAD),
    );
    const viewport = document.querySelector('.va-viewport');
    const node = document.querySelector('g.va-node');
    const drawer = document.querySelector<HTMLElement>('aside.va-drawer');
    viewport?.dispatchEvent(
      pointer(dom, 'pointerdown', { button: 0, clientX: 10, clientY: 10 }),
    );
    viewport?.dispatchEvent(
      pointer(dom, 'pointerup', { clientX: 10, clientY: 10 }),
    );
    node?.dispatchEvent(pointer(dom, 'click', { button: 0 }));
    expect(drawer?.hidden).toBe(false);
    expect(pageErrors).toEqual([]);
  });

  it('suppresses the click that follows a drag past the threshold', async () => {
    const { dom, document } = openArtifact(await renderHtml(PAYLOAD));
    const viewport = document.querySelector('.va-viewport');
    const world = document.querySelector('#va-root svg > g');
    const node = document.querySelector('g.va-node');
    const drawer = document.querySelector<HTMLElement>('aside.va-drawer');
    viewport?.dispatchEvent(
      pointer(dom, 'pointerdown', { button: 0, clientX: 10, clientY: 10 }),
    );
    viewport?.dispatchEvent(
      pointer(dom, 'pointermove', { buttons: 1, clientX: 90, clientY: 90 }),
    );
    const dragged = world?.getAttribute('transform');
    expect(dragged).toContain('translate(80 80)');
    viewport?.dispatchEvent(
      pointer(dom, 'pointerup', { clientX: 90, clientY: 90 }),
    );
    node?.dispatchEvent(pointer(dom, 'click', { button: 0 }));
    expect(drawer?.hidden).toBe(true);
  });

  it('does not pan on hover after the pointer is released outside the viewport', async () => {
    const { dom, document } = openArtifact(await renderHtml(PAYLOAD));
    const viewport = document.querySelector('.va-viewport');
    const world = document.querySelector('#va-root svg > g');
    viewport?.dispatchEvent(
      pointer(dom, 'pointerdown', { button: 0, clientX: 10, clientY: 10 }),
    );
    document.body.dispatchEvent(
      pointer(dom, 'pointerup', { clientX: 400, clientY: 400 }),
    );
    const released = world?.getAttribute('transform');
    viewport?.dispatchEvent(
      pointer(dom, 'pointermove', { buttons: 0, clientX: 300, clientY: 300 }),
    );
    expect(world?.getAttribute('transform')).toBe(released);
  });

  it('zooms the graph from the toolbar control', async () => {
    const { dom, document } = openArtifact(await renderHtml(PAYLOAD));
    const world = document.querySelector('#va-root svg > g');
    const zoomIn = document.querySelector('[aria-label="Zoom in"]');
    zoomIn?.dispatchEvent(pointer(dom, 'click', { button: 0 }));
    expect(world?.getAttribute('transform')).toContain('scale(1.2)');
  });

  it('closes the drawer on Escape and restores node focus', async () => {
    const { dom, document } = openArtifact(await renderHtml(PAYLOAD));
    const node = document.querySelector<SVGGElement>('g.va-node');
    const drawer = document.querySelector<HTMLElement>('aside.va-drawer');
    node?.dispatchEvent(pointer(dom, 'click', { button: 0 }));
    expect(drawer?.hidden).toBe(false);
    document.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(drawer?.hidden).toBe(true);
    expect(document.activeElement).toBe(node);
  });

  it('keeps focus in the search field when Escape is pressed with the drawer closed', async () => {
    const { dom, document } = openArtifact(await renderHtml(PAYLOAD));
    const node = document.querySelector<SVGGElement>('g.va-node');
    const drawer = document.querySelector<HTMLElement>('aside.va-drawer');
    node?.dispatchEvent(pointer(dom, 'click', { button: 0 }));
    document.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    const search = document.querySelector<HTMLInputElement>('input.va-search');
    search?.focus();
    document.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(drawer?.hidden).toBe(true);
    expect(document.activeElement).toBe(search);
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
    const edge = document.querySelector('path.va-edge');
    const coordinates =
      edge?.getAttribute('d')?.match(/-?\d+(?:\.\d+)?/gu) ?? [];
    expect(coordinates).toHaveLength(4);
    const expectedX = (Number(coordinates[0]) + Number(coordinates[2])) / 2;
    const expectedY = (Number(coordinates[1]) + Number(coordinates[3])) / 2;
    expect(Number(labels[0]?.getAttribute('x'))).toBeCloseTo(expectedX, 5);
    expect(Number(labels[0]?.getAttribute('y'))).toBeCloseTo(expectedY, 5);
    expect(edge?.getAttribute('marker-end')).toContain('va-arrow');
    const payload = readJsonBlock(html, 'va-payload') as {
      nodes: {
        id: string;
        x: number;
        y: number;
        width: number;
        height: number;
      }[];
    };
    const endpointOnBoundary = (
      nodeId: string,
      pointX: number,
      pointY: number,
    ): boolean => {
      const node = payload.nodes.find((candidate) => candidate.id === nodeId);
      if (node === undefined) {
        return false;
      }
      const nearX = Math.min(
        Math.abs(pointX - node.x),
        Math.abs(pointX - (node.x + node.width)),
      );
      const nearY = Math.min(
        Math.abs(pointY - node.y),
        Math.abs(pointY - (node.y + node.height)),
      );
      const insideY =
        pointY >= node.y - 4 && pointY <= node.y + node.height + 4;
      const insideX = pointX >= node.x - 4 && pointX <= node.x + node.width + 4;
      return (nearX <= 4 && insideY) || (nearY <= 4 && insideX);
    };
    expect(
      endpointOnBoundary(
        'api-gateway',
        Number(coordinates[0]),
        Number(coordinates[1]),
      ),
    ).toBe(true);
    expect(
      endpointOnBoundary(
        'user-store',
        Number(coordinates[2]),
        Number(coordinates[3]),
      ),
    ).toBe(true);
  });
});

const FIXTURE_PAYLOAD = {
  title: 'Fixture Workspace Map',
  nodes: [
    {
      id: 'app-a',
      label: 'app-a',
      kind: 'app',
      group: 'apps',
      description: 'An example application project.',
    },
    {
      id: 'lib-b',
      label: 'lib-b',
      kind: 'lib',
      group: 'libs',
      description: 'An example library project.',
    },
  ],
  edges: [{ from: 'app-a', to: 'lib-b', kind: 'static' }],
  layout: {
    algorithm: 'elk-layered',
    options: { 'elk.direction': 'RIGHT' },
  },
};

describe('codebase-map html renderer byte identity gate', () => {
  it('matches the pinned sha256 for the CLI fixture document', async () => {
    const rendered = await codebaseMapHtmlRenderer.render(FIXTURE_PAYLOAD, {
      ...RENDER_CONTEXT,
      artifactTitle: 'Fixture Workspace Map',
      generatorVersion: GENERATOR_VERSION,
    });
    const hash = createHash('sha256').update(rendered.bytes).digest('hex');
    expect(hash).toBe(
      'cef8de9022beb5936dafae102009ef7c9b4ea9d4cec226767257da9d6917da88',
    );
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
