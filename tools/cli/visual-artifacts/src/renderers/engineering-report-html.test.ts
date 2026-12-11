import { JSDOM, VirtualConsole } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { ArtifactError } from '../domain/errors';
import { CANONICAL_CSP } from '../domain/html';
import type {
  EngEnvelope,
  EngFinding,
  EngSource,
} from '../domain/engineering-report';
import type { RenderContext } from '../domain/types';
import {
  createEngineeringReportRenderer,
  type EngineeringReportProfile,
} from './engineering-report-html';

const CONTEXT: RenderContext = {
  artifactType: 'sample-report',
  artifactTitle: 'Sample engineering report',
  schemaVersion: 1,
  payloadSchemaVersion: 1,
  generatorVersion: '0.4.0',
  workspaceRoot: '/workspace',
};

interface SamplePayload extends EngEnvelope {
  readonly kind: 'sample';
  readonly findings: readonly EngFinding[];
}

function finding(overrides: Partial<EngFinding> = {}): EngFinding {
  return {
    id: 'first-finding',
    title: 'First finding',
    category: 'config',
    severity: 'medium',
    status: 'open',
    confidence: 'high',
    summary: 'First finding summary text.',
    evidence: [
      {
        kind: 'file',
        ref: 'package.json',
        path: 'package.json',
        line: 1,
        detail: 'First evidence detail.',
      },
    ],
    ...overrides,
  };
}

function payload(overrides: Partial<SamplePayload> = {}): SamplePayload {
  return {
    kind: 'sample',
    title: 'Sample engineering report',
    summary: 'Two findings recorded for the sample report.',
    subject: { commit: '5a3836e', scope: 'tools/cli/visual-artifacts' },
    sections: [
      {
        id: 'method',
        title: 'Method',
        paragraphs: ['Findings were derived from repository files.'],
      },
    ],
    limitations: ['No runtime probing was performed.'],
    findings: [
      finding({
        id: 'critical-finding',
        title: 'Critical finding',
        severity: 'critical',
        verification: {
          state: 'reproduced',
          method: 'unit test',
          evidence: [{ kind: 'command', ref: 'pnpm exec vitest run' }],
        },
      }),
      finding({
        id: 'info-finding',
        title: 'Info finding',
        severity: 'info',
        tags: ['docs'],
      }),
    ],
    ...overrides,
  };
}

const SAMPLE_SOURCES: readonly EngSource[] = [
  { tool: 'eslint', version: '10', command: 'pnpm exec eslint .' },
];

function parseSample(value: unknown): SamplePayload {
  if (
    typeof value !== 'object' ||
    value === null ||
    (value as { kind?: unknown }).kind !== 'sample'
  ) {
    throw new ArtifactError('sample payload rejected');
  }
  return value as SamplePayload;
}

const PROFILE: EngineeringReportProfile<SamplePayload> = {
  typeId: 'sample-report',
  kindLabel: 'Sample report',
  parse: parseSample,
  findings: (sample) => sample.findings,
  view: {
    tabLabel: 'Domain view',
    render: (sample) =>
      `<h2 class="va-panel-title">Domain view</h2><p>${sample.findings.length} findings in the domain view.</p>`,
    overview: () => '<p class="va-note">Sample overview line.</p>',
    sources: () => SAMPLE_SOURCES,
  },
};

const renderer = createEngineeringReportRenderer(PROFILE);

async function renderHtml(value: unknown = payload()): Promise<string> {
  const rendered = await renderer.render(value, CONTEXT);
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

describe('engineering report engine document contract', () => {
  it('produces byte-identical output for the same payload', async () => {
    const first = await renderer.render(payload(), CONTEXT);
    const second = await renderer.render(payload(), CONTEXT);
    expect(Buffer.from(first.bytes).equals(Buffer.from(second.bytes))).toBe(
      true,
    );
  });

  it('embeds the canonical CSP, metadata and payload blocks', async () => {
    const html = await renderHtml();
    const { document } = openDocument(html);
    expect(
      document
        .querySelector('meta[http-equiv="Content-Security-Policy"]')
        ?.getAttribute('content'),
    ).toBe(CANONICAL_CSP);
    expect(
      JSON.parse(document.getElementById('va-metadata')?.textContent ?? ''),
    ).toEqual({
      schema_version: 1,
      artifact_type: 'sample-report',
      generator: 'visual-artifacts',
      generator_version: '0.4.0',
      payload_schema_version: 1,
    });
    expect(
      JSON.parse(document.getElementById('va-payload')?.textContent ?? ''),
    ).toEqual(payload());
  });

  it('renders the tab set with the findings count and domain tab label', async () => {
    const { document } = openDocument(await renderHtml());
    const tabs = Array.from(
      document.querySelectorAll('.va-tabs [role="tab"]'),
    ).map((tab) => tab.textContent);
    expect(tabs).toEqual([
      'Overview',
      'Findings (2)',
      'Domain view',
      'Method and evidence',
      'Sources',
    ]);
    expect(
      document
        .querySelector('.va-tabs [role="tab"]')
        ?.getAttribute('aria-selected'),
    ).toBe('true');
  });

  it('sorts findings by severity and renders evidence text', async () => {
    const { document } = openDocument(await renderHtml());
    const severities = Array.from(
      document.querySelectorAll('article.va-finding'),
    ).map((article) => article.getAttribute('data-severity'));
    expect(severities).toEqual(['critical', 'info']);
    expect(document.body.textContent).toContain('First evidence detail.');
    expect(document.body.textContent).toContain('package.json:1');
  });

  it('renders url evidence as a guarded external citation link', async () => {
    const { document } = openDocument(
      await renderHtml(
        payload({
          findings: [
            finding({
              id: 'critical-finding',
              severity: 'critical',
              evidence: [{ kind: 'url', ref: 'https://example.test/advisory' }],
            }),
            finding({ id: 'info-finding', severity: 'info' }),
          ],
        }),
      ),
    );
    const anchor = document.querySelector('article.va-finding .va-evidence a');
    expect(anchor?.getAttribute('href')).toBe('https://example.test/advisory');
    expect(anchor?.getAttribute('target')).toBe('_blank');
    expect(anchor?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(anchor?.textContent).toBe('https://example.test/advisory');
  });

  it('renders overview counts, method sections, limitations and sources', async () => {
    const { document } = openDocument(await renderHtml());
    expect(document.querySelector('.va-verdict')?.textContent).toContain(
      '2 findings: 1 critical, 1 info.',
    );
    expect(document.body.textContent).toContain('Sample overview line.');
    expect(document.body.textContent).toContain(
      'Findings were derived from repository files.',
    );
    expect(document.body.textContent).toContain(
      'No runtime probing was performed.',
    );
    expect(document.querySelector('.va-sources-table')?.textContent).toContain(
      'eslint',
    );
  });

  it('escapes hostile finding text and never emits anchors or external references', async () => {
    const html = await renderHtml(
      payload({
        findings: [
          finding({
            id: 'critical-finding',
            severity: 'critical',
            title: '<img onerror="alert(1)">',
            summary: '</p><script>alert(2)</script>',
          }),
          finding({
            id: 'info-finding',
            title: 'Info finding',
            severity: 'info',
          }),
        ],
      }),
    );
    const { document, pageErrors } = openDocument(html);
    expect(pageErrors).toEqual([]);
    expect(document.querySelector('article.va-finding h3')?.textContent).toBe(
      '<img onerror="alert(1)">',
    );
    expect(document.querySelector('img')).toBeNull();
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('href=');
    expect(html).not.toContain('<script>alert');
  });

  it('rejects payloads the profile parse rejects', () => {
    expect(() => renderer.render({ kind: 'other' }, CONTEXT)).toThrow(
      ArtifactError,
    );
  });
});

describe('engineering report engine runtime behavior', () => {
  it('switches tabs on click and with arrow keys', async () => {
    const { dom, document } = openDocument(await renderHtml());
    const findingsTab = mustElement(document, '#va-tab-findings');
    const findingsPanel = mustElement(document, '#va-panel-findings');
    const overviewPanel = mustElement(document, '#va-panel-overview');
    expect(overviewPanel.hidden).toBe(false);
    expect(findingsPanel.hidden).toBe(true);
    findingsTab.click();
    expect(findingsTab.getAttribute('aria-selected')).toBe('true');
    expect(findingsPanel.hidden).toBe(false);
    expect(overviewPanel.hidden).toBe(true);
    mustElement(document, '#va-tab-findings').dispatchEvent(
      new dom.window.KeyboardEvent('keydown', {
        key: 'ArrowRight',
        bubbles: true,
      }),
    );
    expect(
      document.getElementById('va-tab-domain')?.getAttribute('aria-selected'),
    ).toBe('true');
    expect(mustElement(document, '#va-panel-domain').hidden).toBe(false);
  });

  it('expands and collapses finding details', async () => {
    const { document } = openDocument(await renderHtml());
    const toggle = mustElement(document, '.va-toggle');
    const details = mustElement(
      document,
      `#${toggle.getAttribute('aria-controls') ?? ''}`,
    );
    expect(details.hidden).toBe(true);
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(details.hidden).toBe(false);
    toggle.click();
    expect(details.hidden).toBe(true);
  });

  it('filters findings by severity and search text with a live count', async () => {
    const { dom, document } = openDocument(await renderHtml());
    const count = mustElement(document, '.va-result-count');
    expect(count.textContent).toBe('2 of 2 findings shown.');
    const severity = mustElement(
      document,
      'select[data-filter="severity"]',
    ) as HTMLSelectElement;
    severity.value = 'critical';
    severity.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    expect(count.textContent).toBe('1 of 2 findings shown.');
    expect(
      document.querySelectorAll('article.va-finding[hidden]'),
    ).toHaveLength(1);
    const search = mustElement(
      document,
      '.va-filter-search input',
    ) as HTMLInputElement;
    search.value = 'missing text';
    search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    expect(count.textContent).toBe('0 of 2 findings shown.');
  });
});
