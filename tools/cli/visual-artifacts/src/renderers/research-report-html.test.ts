import { JSDOM, VirtualConsole } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { CANONICAL_CSP } from '../domain/html';
import type { RenderContext } from '../domain/types';
import type { ResearchReportPayload } from '../domain/types/research-report';
import { researchReportHtmlRenderer } from './research-report-html';

const CONTEXT: RenderContext = {
  artifactType: 'research-report',
  artifactTitle: 'Citation verification for research artifacts',
  schemaVersion: 1,
  payloadSchemaVersion: 1,
  generatorVersion: '0.4.0',
  workspaceRoot: '/workspace',
};

const PAYLOAD: ResearchReportPayload = {
  title: 'Citation verification for research artifacts',
  summary:
    'Offline provenance digests are the deterministic default for citation verification.',
  scope: 'Artifact citation integrity',
  researchQuestions: [
    {
      id: 'deterministic-verification',
      question:
        'Which citation verification strategy keeps artifact builds deterministic?',
      status: 'answered',
      answeredBy: ['offline-first-decision'],
    },
    {
      id: 'probe-cost',
      question: 'How expensive is live reachability probing at scale?',
      status: 'open',
    },
  ],
  methodology: [
    {
      id: 'landscape',
      title: 'Review evidence-oriented research tooling',
      tool: 'web research',
      query: 'citation verification strategy',
    },
  ],
  sources: [
    {
      id: 'probe-implementation',
      kind: 'file',
      ref: 'src/domain/evidence-probe-fs.ts',
      title: 'Evidence probe implementation',
      classification: 'primary',
    },
    {
      id: 'consensus-meter',
      kind: 'url',
      ref: 'https://example.test/consensus-meter',
      title: 'Consensus meter methodology note',
      classification: 'external',
      provenance: {
        retrievedAt: '2026-12-10',
        contentSha256:
          '9f2f0c1b7a4e6d8b3c5a7e9f1d4b6c8a0e2f4d6b8c1a3e5f7d9b0c2a4e6f8b1d',
      },
    },
  ],
  claims: [
    {
      id: 'probe-scope',
      kind: 'fact',
      statement: 'The evidence probe verifies files, line counts and commits.',
      confidence: 'high',
      status: 'verified',
      evidence: [
        {
          kind: 'file',
          ref: 'src/domain/evidence-probe-fs.ts',
          sourceId: 'probe-implementation',
        },
      ],
      links: [{ rel: 'supports', target: 'offline-first-decision' }],
    },
    {
      id: 'head-probe-noise',
      kind: 'hypothesis',
      statement:
        'Live HEAD probes produce false negatives on gated publishers.',
      confidence: 'low',
      status: 'open',
      evidence: [
        {
          kind: 'url',
          ref: 'https://example.test/consensus-meter',
          detail: 'Publisher behaviour observed while probing external links.',
          sourceId: 'consensus-meter',
        },
      ],
      falsifiers: [
        'A probe run over the cited publisher set returns no false negatives.',
      ],
      links: [{ rel: 'alternative_to', target: 'digest-only' }],
    },
    {
      id: 'offline-first-decision',
      kind: 'recommendation',
      statement:
        'Verify citations offline by default and probe live only opt-in.',
      confidence: 'medium',
      status: 'proposed',
      evidence: [{ kind: 'file', ref: 'src/domain/evidence-probe-fs.ts' }],
    },
    {
      id: 'digest-only',
      kind: 'hypothesis',
      statement:
        'A captured content digest detects source drift without a network.',
      confidence: 'medium',
      status: 'supported',
      evidence: [{ kind: 'file', ref: 'src/domain/evidence-probe-fs.ts' }],
    },
  ],
  limitations: [
    'The tooling survey covered three products and did not measure citation accuracy.',
  ],
  sections: [
    {
      id: 'method',
      title: 'Method',
      paragraphs: ['Each strategy was tested against deterministic builds.'],
    },
  ],
};

async function renderHtml(payload: unknown = PAYLOAD): Promise<string> {
  const rendered = await researchReportHtmlRenderer.render(payload, CONTEXT);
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

describe('research report html renderer document contract', () => {
  it('produces byte-identical output for the same payload', async () => {
    const first = await researchReportHtmlRenderer.render(PAYLOAD, CONTEXT);
    const second = await researchReportHtmlRenderer.render(PAYLOAD, CONTEXT);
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

  it('declares the document language from the payload and defaults to english', async () => {
    const localized = await renderHtml({ ...PAYLOAD, lang: 'vi' });
    expect(
      openDocument(localized).document.documentElement.getAttribute('lang'),
    ).toBe('vi');
    const english = await renderHtml();
    expect(
      openDocument(english).document.documentElement.getAttribute('lang'),
    ).toBe('en');
  });

  it('escapes the artifact title', async () => {
    const html = await researchReportHtmlRenderer.render(PAYLOAD, {
      ...CONTEXT,
      artifactTitle: 'A < B & C',
    });
    expect(new TextDecoder().decode(html.bytes)).toContain(
      '<title>A &lt; B &amp; C</title>',
    );
  });
});

describe('research report html renderer executed runtime', () => {
  it('renders questions, claims, limitations and sources without page errors', async () => {
    const html = await renderHtml();
    const { document, pageErrors } = openDocument(html);
    expect(document.querySelector('h1')?.textContent).toBe(
      'Citation verification for research artifacts',
    );
    expect(document.querySelector('.va-stats')?.textContent).toBe(
      '4 claims, 1 verified, 2 hypotheses.',
    );
    expect(document.querySelectorAll('.va-question')).toHaveLength(2);
    expect(document.querySelector('.va-question .va-badge')?.textContent).toBe(
      'answered',
    );
    expect(document.querySelectorAll('article.va-claim')).toHaveLength(4);
    expect(document.querySelector('.va-claim-counts')?.textContent).toBe(
      'evidence 1, supports 1',
    );
    expect(document.querySelectorAll('.va-limitation')).toHaveLength(1);
    expect(document.querySelector('.va-limitation')?.textContent).toBe(
      'The tooling survey covered three products and did not measure citation accuracy.',
    );
    expect(document.querySelectorAll('.va-source')).toHaveLength(2);
    expect(document.querySelector('.va-source-ref')?.textContent).toBe(
      'src/domain/evidence-probe-fs.ts',
    );
    expect(document.querySelector('.va-context h3')?.textContent).toBe(
      'Method',
    );
    expect(pageErrors).toEqual([]);
  });

  it('renders research questions with answers linked to their claims', async () => {
    const html = await renderHtml();
    const { dom, document } = openDocument(html);
    const question = mustElement(document, '.va-question');
    const targetButton = mustElement(question, '.va-question-targets button');
    expect(targetButton.textContent).toBe('offline-first-decision');
    const claimCard = mustElement(document, '#claim-offline-first-decision');
    expect(claimCard.hasAttribute('hidden')).toBe(false);
    targetButton.dispatchEvent(
      new dom.window.MouseEvent('click', { bubbles: true }),
    );
    expect(claimCard.hasAttribute('hidden')).toBe(false);
  });

  it('renders citation popovers from the source registry', async () => {
    const html = await renderHtml();
    const { document } = openDocument(html);
    const citeButton = mustElement(document, '.va-cite');
    expect(citeButton.textContent).toBe('[1] probe-implementation');
    expect(citeButton.getAttribute('aria-expanded')).toBe('false');
    const card = mustElement(document, '.va-cite-card');
    expect(card.hasAttribute('hidden')).toBe(true);
    citeButton.click();
    expect(citeButton.getAttribute('aria-expanded')).toBe('true');
    expect(card.hasAttribute('hidden')).toBe(false);
    expect(card.textContent).toContain('primary');
    expect(card.textContent).toContain('probe-implementation');
    citeButton.click();
    expect(citeButton.getAttribute('aria-expanded')).toBe('false');
    expect(card.hasAttribute('hidden')).toBe(true);
  });

  it('renders url evidence as a guarded external citation link', async () => {
    const html = await renderHtml();
    const { document } = openDocument(html);
    const anchors = document.querySelectorAll('.va-evidence a');
    expect(anchors).toHaveLength(2);
    for (const anchor of anchors) {
      expect(anchor.getAttribute('href')).toBe(
        'https://example.test/consensus-meter',
      );
      expect(anchor.getAttribute('target')).toBe('_blank');
      expect(anchor.getAttribute('rel')).toBe('noopener noreferrer');
      expect(anchor.textContent).toBe('https://example.test/consensus-meter');
    }
  });

  it('renders the sources list with guarded external citation links', async () => {
    const html = await renderHtml();
    const { document } = openDocument(html);
    const anchor = document.querySelector('.va-source-ref a');
    expect(anchor?.getAttribute('href')).toBe(
      'https://example.test/consensus-meter',
    );
    expect(anchor?.getAttribute('target')).toBe('_blank');
    expect(anchor?.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('shows falsifier boxes on claims that declare them', async () => {
    const html = await renderHtml();
    const { document } = openDocument(html);
    const falsifierBox = mustElement(
      document,
      '#claim-head-probe-noise .va-falsifiers',
    );
    expect(
      falsifierBox.querySelector('.va-falsifiers-title')?.textContent,
    ).toBe('How this claim could be falsified');
    expect(document.querySelectorAll('.va-falsifier')).toHaveLength(1);
  });

  it('compares competing hypotheses side by side', async () => {
    const html = await renderHtml();
    const { document } = openDocument(html);
    expect(document.querySelector('.va-compare-head')?.textContent).toBe(
      'head-probe-noise vs digest-only',
    );
    const cells = document.querySelectorAll('.va-compare-cell');
    expect(cells).toHaveLength(2);
    expect(cells[0]?.querySelector('.va-compare-id')?.textContent).toBe(
      'head-probe-noise (open, confidence low)',
    );
    expect(cells[1]?.querySelector('.va-compare-meta')?.textContent).toBe(
      'evidence 1, falsifiers 0',
    );
  });

  it('filters claims by kind, status, confidence and search text', async () => {
    const html = await renderHtml();
    const { dom, document } = openDocument(html);
    const selects =
      document.querySelectorAll<HTMLSelectElement>('.va-filter select');
    expect(selects).toHaveLength(3);
    const cards = document.querySelectorAll<HTMLElement>('article.va-claim');
    const choose = (select: HTMLSelectElement, value: string): void => {
      select.value = value;
      select.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    };
    choose(selects.item(0), 'hypothesis');
    expect(cards[0]?.hidden).toBe(true);
    expect(cards[1]?.hidden).toBe(false);
    expect(cards[2]?.hidden).toBe(true);
    expect(cards[3]?.hidden).toBe(false);
    expect(document.querySelector('.va-result-count')?.textContent).toBe(
      '2 of 4 claims shown.',
    );
    choose(selects.item(0), 'all');
    choose(selects.item(1), 'verified');
    expect(cards[0]?.hidden).toBe(false);
    expect(cards[1]?.hidden).toBe(true);
    choose(selects.item(1), 'all');
    choose(selects.item(2), 'low');
    expect(cards[1]?.hidden).toBe(false);
    expect(cards[2]?.hidden).toBe(true);
    choose(selects.item(2), 'all');
    const search = mustElement(
      document,
      '.va-filter-search input',
    ) as HTMLInputElement;
    search.value = 'no match at all';
    search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    expect(document.querySelector('.va-result-count')?.textContent).toBe(
      '0 of 4 claims shown.',
    );
    const empty = mustElement(document, '.va-empty');
    expect(empty.hidden).toBe(false);
    expect(empty.textContent).toBe('No claims match the current filters.');
  });

  it('keeps every heading level within one step of the previous heading', async () => {
    const html = await renderHtml();
    const { document } = openDocument(html);
    const levels = Array.from(
      document.querySelectorAll('h1, h2, h3, h4, h5, h6'),
    ).map((heading) => Number(heading.tagName.charAt(1)));
    let previous = 0;
    for (const level of levels) {
      expect(level, levels.join(',')).toBeLessThanOrEqual(previous + 1);
      previous = level;
    }
    expect(mustElement(document, '.va-falsifiers-title').tagName).toBe('H3');
    expect(mustElement(document, '.va-compare-id').tagName).toBe('H3');
  });

  it('omits the comparison section when no hypotheses compete', async () => {
    const html = await renderHtml({
      ...PAYLOAD,
      claims: PAYLOAD.claims.map((claim) => {
        const links = claim.links?.filter(
          (link) => link.rel !== 'alternative_to',
        );
        return { ...claim, links: links?.length ? links : undefined };
      }),
    });
    const { document } = openDocument(html);
    expect(document.querySelector('.va-compare')).toBeNull();
  });
});

describe('research report html renderer failure contract', () => {
  it('rejects a payload that violates the research report schema', () => {
    expect(() =>
      researchReportHtmlRenderer.render({ ...PAYLOAD, claims: [] }, CONTEXT),
    ).toThrow(/research-report payload does not match its schema/u);
  });
});
