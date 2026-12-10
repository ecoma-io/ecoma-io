import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { ArtifactError } from '../domain/errors';
import type { RenderContext } from '../domain/types';
import {
  flowMapArtifactType,
  parseFlowMapPayload,
} from '../domain/types/flow-map';
import { flowMapHtmlRenderer } from './flow-map-html';

const RENDER_CONTEXT: RenderContext = {
  artifactType: 'flow-map',
  artifactTitle: 'Build Pipeline Data Flow',
  schemaVersion: 1,
  payloadSchemaVersion: 1,
  generatorVersion: '0.4.0',
  workspaceRoot: '/workspace',
};

const PAYLOAD = parseFlowMapPayload(flowMapArtifactType.fixtures[0]);

async function renderHtml(payload: unknown = PAYLOAD): Promise<string> {
  const rendered = await flowMapHtmlRenderer.render(payload, RENDER_CONTEXT);
  expect(rendered.formatId).toBe('html');
  expect(rendered.sidecarPatch).toEqual({});
  return new TextDecoder().decode(rendered.bytes);
}

describe('flow-map html renderer determinism', () => {
  it('produces byte-identical output for the same payload', async () => {
    const first = await flowMapHtmlRenderer.render(PAYLOAD, RENDER_CONTEXT);
    const second = await flowMapHtmlRenderer.render(PAYLOAD, RENDER_CONTEXT);
    expect(Buffer.from(first.bytes).equals(Buffer.from(second.bytes))).toBe(
      true,
    );
  });
});

describe('flow-map html renderer document structure', () => {
  it('renders an ordered accessible step list with routes and kinds', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const document = dom.window.document;
    const steps = document.querySelectorAll('li.va-flow-step');
    expect(steps).toHaveLength(3);
    const first = steps[0] as Element;
    expect(first.querySelector('h3')?.textContent).toBe('submits source');
    expect(first.querySelector('.va-flow-route')?.textContent).toBe(
      'Artifact author -> visual-artifacts CLI sync',
    );
    expect(first.querySelector('.va-chip')?.textContent).toBe('sync');
    const last = steps[2] as Element;
    expect(last.querySelector('.va-chip')?.textContent).toBe('async');
    const ol = document.querySelector('ol.va-flow-steps');
    expect(ol?.getAttribute('aria-label')).toBe('Ordered steps');
  });

  it('renders transfer names and shapes as code', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const document = dom.window.document;
    const transfers = Array.from(
      document.querySelectorAll('p.va-flow-transfer'),
    ).map((paragraph) => paragraph.textContent);
    expect(transfers[0]).toBe(
      'Transfer: Artifact Model — { schema_version, artifact_type, payload }',
    );
    expect(document.querySelector('p.va-flow-transfer')?.innerHTML).toContain(
      '<code>',
    );
  });

  it('renders the participant inventory with kind chips', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const document = dom.window.document;
    const participants = document.querySelector(
      'ul[aria-label="Participants"]',
    );
    expect(participants?.querySelectorAll('li')).toHaveLength(4);
    expect(participants?.textContent).toContain('visual-artifacts CLI');
    expect(participants?.textContent).toContain('store');
  });

  it('announces the subject as a chip', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    expect(dom.window.document.querySelector('.va-chip')?.textContent).toBe(
      'subject: data',
    );
  });

  it('ships no scene runtime because the flow is a static document', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    expect(dom.window.document.querySelector('[data-scene]')).toBeNull();
    expect(dom.window.document.querySelector('svg')).toBeNull();
  });

  it('renders the empty state when a flow has no steps', async () => {
    const html = await renderHtml({ ...PAYLOAD, steps: [] });
    const dom = new JSDOM(html);
    expect(dom.window.document.body.textContent).toContain(
      'No steps to display.',
    );
  });
});

describe('flow-map html renderer escaping and failure contract', () => {
  it('escapes step labels as HTML text', async () => {
    const html = await renderHtml({
      ...PAYLOAD,
      steps: [
        {
          from: 'author',
          to: 'cli',
          label: 'submits <source>',
          kind: 'sync',
        },
      ],
    });
    const dom = new JSDOM(html);
    expect(dom.window.document.querySelector('li h3')?.innerHTML).toBe(
      'submits &lt;source&gt;',
    );
  });

  it('rejects a payload that violates the flow-map schema', async () => {
    await expect(
      flowMapHtmlRenderer.render(
        { title: '', subject: 'code', participants: [], steps: [] },
        RENDER_CONTEXT,
      ),
    ).rejects.toThrow(ArtifactError);
    await expect(
      flowMapHtmlRenderer.render(
        { title: '', subject: 'code', participants: [], steps: [] },
        RENDER_CONTEXT,
      ),
    ).rejects.toThrow(/does not match its schema/u);
  });
});
