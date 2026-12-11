import { JSDOM, VirtualConsole } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { CANONICAL_CSP } from '../domain/html';
import type { RenderContext } from '../domain/types';
import type { ReportPayload } from '../domain/types/report';
import { reportHtmlRenderer } from './report-html';

const CONTEXT: RenderContext = {
  artifactType: 'report',
  artifactTitle: 'Dependency hardening review',
  schemaVersion: 1,
  payloadSchemaVersion: 1,
  generatorVersion: '0.3.0',
  workspaceRoot: '/workspace',
};

const PAYLOAD: ReportPayload = {
  title: 'Dependency hardening review',
  summary: 'Two findings in the publication path.',
  scope: 'visual-artifacts',
  findings: [
    {
      id: 'atomic-publication',
      title: 'Sidecar is renamed last',
      severity: 'high',
      status: 'confirmed',
      confidence: 'high',
      summary: 'An interrupted build leaves a missing sidecar, not a mismatch.',
      impact: 'The previous artifact stays readable.',
      evidence: [
        {
          kind: 'file',
          ref: 'src/domain/sidecar.ts',
          path: 'src/domain/sidecar.ts',
          line: 136,
          detail: 'The sidecar rename follows the output rename.',
        },
      ],
      tags: ['integrity'],
    },
    {
      id: 'click-capture',
      title: 'Pointer capture blocks node clicks',
      severity: 'critical',
      status: 'open',
      confidence: 'medium',
      summary: 'The viewport captures the pointer before the node receives it.',
      evidence: [
        {
          kind: 'command',
          ref: 'pnpm exec nx test visual-artifacts-cli',
          detail: 'A real-browser probe reproduced the failure.',
        },
      ],
    },
  ],
  sections: [
    {
      id: 'method',
      title: 'Method',
      paragraphs: [
        'Findings were reproduced from the built artifact in Chromium.',
      ],
    },
  ],
};

async function renderHtml(payload: unknown = PAYLOAD): Promise<string> {
  const rendered = await reportHtmlRenderer.render(payload, CONTEXT);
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

function mustElement(root: ParentNode, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector);
  if (element === null) {
    throw new Error(`expected ${selector} to exist`);
  }
  return element;
}

describe('report html renderer document contract', () => {
  it('produces byte-identical output for the same payload', async () => {
    const first = await reportHtmlRenderer.render(PAYLOAD, CONTEXT);
    const second = await reportHtmlRenderer.render(PAYLOAD, CONTEXT);
    expect(Buffer.from(first.bytes).equals(Buffer.from(second.bytes))).toBe(
      true,
    );
  });

  it('embeds the canonical CSP in the document head', async () => {
    const html = await renderHtml();
    const { document } = openDocument(html);
    const meta = document.querySelector(
      'meta[http-equiv="Content-Security-Policy"]',
    );
    expect(meta?.getAttribute('content')).toBe(CANONICAL_CSP);
    expect(meta?.closest('head')).not.toBeNull();
  });

  it('declares the document language from the payload', async () => {
    const html = await renderHtml({ ...PAYLOAD, lang: 'vi' });
    const { document } = openDocument(html);
    expect(document.documentElement.getAttribute('lang')).toBe('vi');
  });

  it('defaults the document language to english', async () => {
    const { document } = openDocument(await renderHtml());
    expect(document.documentElement.getAttribute('lang')).toBe('en');
  });

  it('escapes the artifact title', async () => {
    const html = await reportHtmlRenderer.render(PAYLOAD, {
      ...CONTEXT,
      artifactTitle: 'A < B & C',
    });
    expect(new TextDecoder().decode(html.bytes)).toContain(
      '<title>A &lt; B &amp; C</title>',
    );
  });
});

describe('report html renderer executed runtime', () => {
  it('renders the summary, findings and context without page errors', async () => {
    const html = await renderHtml();
    const { document, pageErrors } = openDocument(html);
    expect(document.querySelector('h1')?.textContent).toBe(
      'Dependency hardening review',
    );
    expect(document.querySelector('.va-summary')?.textContent).toBe(
      'Two findings in the publication path.',
    );
    expect(document.querySelector('.va-stats')?.textContent).toBe(
      '2 findings, 1 confirmed.',
    );
    expect(document.querySelectorAll('article.va-finding')).toHaveLength(2);
    expect(document.querySelectorAll('article.va-finding h3')).toHaveLength(2);
    expect(document.querySelector('.va-evidence code')?.textContent).toBe(
      'src/domain/sidecar.ts',
    );
    expect(document.querySelector('.va-evidence-place')?.textContent).toBe(
      'src/domain/sidecar.ts:136',
    );
    expect(document.querySelector('.va-context h3')?.textContent).toBe(
      'Method',
    );
    expect(document.querySelector('.va-result-count')?.textContent).toBe(
      '2 of 2 findings shown.',
    );
    expect(pageErrors).toEqual([]);
  });

  it('filters findings by severity, status, confidence and search text', async () => {
    const html = await renderHtml();
    const { dom, document } = openDocument(html);
    const selects =
      document.querySelectorAll<HTMLSelectElement>('.va-filter select');
    expect(selects).toHaveLength(3);
    const cards = document.querySelectorAll<HTMLElement>('article.va-finding');
    const choose = (select: HTMLSelectElement, value: string): void => {
      select.value = value;
      select.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    };
    choose(selects.item(0), 'critical');
    expect(cards[0]?.hidden).toBe(true);
    expect(cards[1]?.hidden).toBe(false);
    expect(document.querySelector('.va-result-count')?.textContent).toBe(
      '1 of 2 findings shown.',
    );
    choose(selects.item(0), 'all');
    choose(selects.item(1), 'open');
    expect(cards[0]?.hidden).toBe(true);
    expect(cards[1]?.hidden).toBe(false);
    choose(selects.item(1), 'all');
    choose(selects.item(2), 'high');
    expect(cards[0]?.hidden).toBe(false);
    expect(cards[1]?.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>('.va-empty')?.hidden).toBe(true);
    choose(selects.item(2), 'all');
    const search = mustElement(
      document,
      '.va-filter-search input',
    ) as HTMLInputElement;
    search.value = 'no match at all';
    search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    expect(cards[0]?.hidden).toBe(true);
    expect(cards[1]?.hidden).toBe(true);
    expect(document.querySelector('.va-result-count')?.textContent).toBe(
      '0 of 2 findings shown.',
    );
    expect(document.querySelector<HTMLElement>('.va-empty')?.hidden).toBe(
      false,
    );
    expect(document.querySelector<HTMLElement>('.va-empty')?.textContent).toBe(
      'No findings match the current filters.',
    );
  });

  it('shows confidence and status badges on each finding', async () => {
    const html = await renderHtml();
    const { document } = openDocument(html);
    expect(
      document.querySelector('.va-finding .va-severity-critical')?.textContent,
    ).toBe('critical');
    expect(document.querySelector('.va-finding .va-status')?.textContent).toBe(
      'confirmed',
    );
    expect(
      document.querySelector('.va-finding .va-confidence')?.textContent,
    ).toBe('confidence: high');
  });

  it('renders url evidence as a guarded external citation link', async () => {
    const html = await renderHtml({
      ...PAYLOAD,
      findings: [
        {
          ...PAYLOAD.findings[1],
          evidence: [
            {
              kind: 'url',
              ref: 'https://example.test/evidence',
            },
          ],
        },
      ],
    });
    const { document } = openDocument(html);
    const anchor = document.querySelector('.va-evidence a');
    expect(anchor?.getAttribute('href')).toBe('https://example.test/evidence');
    expect(anchor?.getAttribute('target')).toBe('_blank');
    expect(anchor?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(anchor?.textContent).toBe('https://example.test/evidence');
  });
});

describe('report html renderer failure contract', () => {
  it('rejects a payload that violates the report schema', () => {
    expect(() =>
      reportHtmlRenderer.render({ ...PAYLOAD, findings: [] }, CONTEXT),
    ).toThrow(/report payload does not match its schema/u);
  });
});
