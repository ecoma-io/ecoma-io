import { JSDOM, VirtualConsole } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { ArtifactError } from '../domain/errors';
import type { RenderContext } from '../domain/types';
import {
  parseTimelinePayload,
  timelineArtifactType,
} from '../domain/types/timeline';
import { timelineHtmlRenderer } from './timeline-html';

const RENDER_CONTEXT: RenderContext = {
  artifactType: 'timeline',
  artifactTitle: 'Architecture Decision Timeline',
  schemaVersion: 1,
  payloadSchemaVersion: 1,
  generatorVersion: '0.4.0',
  workspaceRoot: '/workspace',
};

const PAYLOAD = parseTimelinePayload(timelineArtifactType.fixtures[0]);

async function renderHtml(payload: unknown = PAYLOAD): Promise<string> {
  const rendered = await timelineHtmlRenderer.render(payload, RENDER_CONTEXT);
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

describe('timeline html renderer determinism', () => {
  it('produces byte-identical output for the same payload', async () => {
    const first = await timelineHtmlRenderer.render(PAYLOAD, RENDER_CONTEXT);
    const second = await timelineHtmlRenderer.render(PAYLOAD, RENDER_CONTEXT);
    expect(Buffer.from(first.bytes).equals(Buffer.from(second.bytes))).toBe(
      true,
    );
  });
});

describe('timeline html renderer document structure', () => {
  it('orders entries chronologically regardless of payload order', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const items = dom.window.document.querySelectorAll('li.va-event');
    expect(items).toHaveLength(2);
    expect(items[0]?.querySelector('time')?.getAttribute('datetime')).toBe(
      '2026-10-02',
    );
    expect(items[0]?.querySelector('h3')?.textContent).toBe(
      'Keep artifacts CLI-generated and standalone',
    );
    expect(items[1]?.querySelector('h3')?.textContent).toBe(
      'Use a schema registry for artifact payloads',
    );
  });

  it('renders status badges and evidence references per entry', async () => {
    const html = await renderHtml();
    const dom = new JSDOM(html);
    const document = dom.window.document;
    const badges = Array.from(document.querySelectorAll('.va-badge')).map(
      (badge) => badge.textContent,
    );
    expect(badges).toEqual(['superseded', 'accepted']);
    const refs = document.querySelectorAll('ul.va-event-refs code');
    expect(Array.from(refs).map((ref) => ref.textContent)).toEqual([
      'docs/adr/0001-cli-first.md',
      'docs/adr/0002-schema-registry.md',
    ]);
  });

  it('renders the empty state when the timeline has no events', async () => {
    const html = await renderHtml({ ...PAYLOAD, events: [] });
    const dom = new JSDOM(html);
    expect(dom.window.document.body.textContent).toContain(
      'No entries to display.',
    );
  });

  it('omits the status filter when no event carries a status', async () => {
    const html = await renderHtml({
      title: 'History',
      ontology: 'development-history',
      events: [{ id: 'e1', date: '2026-01-01', title: 'Commit' }],
    });
    const dom = new JSDOM(html);
    expect(dom.window.document.getElementById('va-status-filter')).toBeNull();
    expect(dom.window.document.getElementById('va-search')).not.toBeNull();
  });
});

describe('timeline html renderer runtime', () => {
  it('counts entries and filters by status and search text', async () => {
    const html = await renderHtml();
    const { dom, document, pageErrors } = openDocument(html);
    expect(document.getElementById('va-count')?.textContent).toBe(
      '2 of 2 entries',
    );
    const statusFilter = document.getElementById(
      'va-status-filter',
    ) as HTMLSelectElement;
    const optionValues = Array.from(statusFilter.options).map(
      (option) => option.value,
    );
    expect(optionValues).toEqual(['all', 'accepted', 'superseded']);
    statusFilter.value = 'accepted';
    statusFilter.dispatchEvent(
      new dom.window.Event('change', { bubbles: true }),
    );
    expect(document.getElementById('va-count')?.textContent).toBe(
      '1 of 2 entries',
    );
    const visible = Array.from(
      document.querySelectorAll<HTMLElement>('li.va-event'),
    ).filter((item) => !item.hidden);
    expect(visible).toHaveLength(1);
    expect(visible[0]?.getAttribute('data-status')).toBe('accepted');
    statusFilter.value = 'all';
    statusFilter.dispatchEvent(
      new dom.window.Event('change', { bubbles: true }),
    );
    const search = document.getElementById('va-search') as HTMLInputElement;
    search.value = 'schema registry';
    search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    expect(document.getElementById('va-count')?.textContent).toBe(
      '1 of 2 entries',
    );
    expect(pageErrors).toEqual([]);
  });
});

describe('timeline html renderer failure contract', () => {
  it('rejects a payload that violates the timeline schema', async () => {
    await expect(
      timelineHtmlRenderer.render(
        { title: '', ontology: 'architecture-decisions', events: [] },
        RENDER_CONTEXT,
      ),
    ).rejects.toThrow(ArtifactError);
    await expect(
      timelineHtmlRenderer.render(
        { title: '', ontology: 'architecture-decisions', events: [] },
        RENDER_CONTEXT,
      ),
    ).rejects.toThrow(/does not match its schema/u);
  });
});
