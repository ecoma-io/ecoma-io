import { JSDOM, VirtualConsole } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { CANONICAL_CSP } from '../domain/html';
import type { RenderContext } from '../domain/types';
import type { InvestigationReportPayload } from '../domain/types/investigation-report';
import { investigationReportHtmlRenderer } from './investigation-report-html';

const CONTEXT: RenderContext = {
  artifactType: 'investigation-report',
  artifactTitle: 'Sidecar mismatch in artifact publication',
  schemaVersion: 1,
  payloadSchemaVersion: 1,
  generatorVersion: '0.4.0',
  workspaceRoot: '/workspace',
};

const PAYLOAD: InvestigationReportPayload = {
  title: 'Sidecar mismatch in artifact publication',
  summary:
    'An interrupted build published an output without its matching sidecar.',
  scope: 'visual-artifacts publication path',
  problem: {
    context: 'A preview build was interrupted between the two renames.',
    impact: 'Consumers read a sidecar that did not match the artifact.',
    scope: 'The atomic publication step.',
  },
  timeline: [
    {
      at: '2026-12-10T09:00:00.000Z',
      phase: 'detection',
      title: 'Validation fails on a published preview',
      detail: 'The validator reported a mismatching digest.',
      actor: 'preview pipeline',
    },
    {
      at: '2026-12-10T09:20:00.000Z',
      phase: 'diagnosis',
      title: 'Rename order inspected',
      detail: 'The sidecar rename runs before the output rename.',
    },
  ],
  observations: [
    {
      id: 'rename-order',
      at: '2026-12-10T09:22:00.000Z',
      summary: 'The sidecar is renamed before the output in the publish step.',
      evidence: [
        {
          kind: 'file',
          ref: 'src/domain/sidecar.ts',
          path: 'src/domain/sidecar.ts',
          line: 136,
          sourceId: 'publish-module',
        },
      ],
    },
  ],
  experiments: [
    {
      id: 'inject-rename-failure',
      hypothesisId: 'rename-window',
      question: 'Does renaming the output first keep the pair consistent?',
      method: 'Failure injection around the rename step.',
      outcome: 'confirmed',
      outcomeDetail: 'The mismatch no longer reproduces.',
      evidence: [
        {
          kind: 'command',
          ref: 'pnpm exec nx test visual-artifacts-cli',
          sourceId: 'publication-suite',
        },
      ],
    },
  ],
  sources: [
    {
      id: 'publish-module',
      kind: 'file',
      ref: 'src/domain/sidecar.ts',
      classification: 'primary',
    },
    {
      id: 'publication-suite',
      kind: 'command',
      ref: 'pnpm exec nx test visual-artifacts-cli',
      classification: 'derived',
    },
  ],
  claims: [
    {
      id: 'rename-window',
      kind: 'hypothesis',
      statement:
        'An interruption between the renames leaves a sidecar without its output.',
      confidence: 'high',
      status: 'confirmed',
      evidence: [
        {
          kind: 'file',
          ref: 'src/domain/sidecar.ts',
          path: 'src/domain/sidecar.ts',
          line: 136,
          sourceId: 'publish-module',
        },
        {
          kind: 'command',
          ref: 'pnpm exec nx test visual-artifacts-cli',
          sourceId: 'publication-suite',
        },
      ],
      links: [{ rel: 'explains', target: 'stale-sidecar' }],
    },
    {
      id: 'stale-sidecar',
      kind: 'fact',
      statement: 'The published sidecar did not match the published output.',
      confidence: 'high',
      status: 'verified',
      evidence: [
        {
          kind: 'file',
          ref: 'src/domain/sidecar.ts',
          path: 'src/domain/sidecar.ts',
          line: 136,
        },
      ],
    },
  ],
  rootCause: {
    claimId: 'rename-window',
    narrative:
      'The sidecar was renamed before the output, so an interruption publishes a stale pair.',
  },
  resolution: {
    summary: 'The output is renamed before the sidecar in the publish step.',
    status: 'resolved',
    evidence: [
      {
        kind: 'file',
        ref: 'src/domain/sidecar.ts',
        path: 'src/domain/sidecar.ts',
        line: 136,
      },
    ],
  },
  followUps: [
    {
      id: 'publish-order-test',
      action: 'Keep a regression test asserting the rename order.',
      owner: 'visual-artifacts',
      status: 'done',
      tracking: 'PR 19',
    },
  ],
  limitations: ['The failure injection ran only on the local workspace path.'],
  sections: [
    {
      id: 'method',
      title: 'Method',
      paragraphs: ['The interruption is reproduced locally before the fix.'],
    },
  ],
};

function firstObservation(): InvestigationReportPayload['observations'][number] {
  const observation = PAYLOAD.observations[0];
  if (observation === undefined) {
    throw new Error('payload must contain at least one observation');
  }
  return observation;
}

async function renderHtml(payload: unknown = PAYLOAD): Promise<string> {
  const rendered = await investigationReportHtmlRenderer.render(
    payload,
    CONTEXT,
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

function mustElement(root: ParentNode, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector);
  if (element === null) {
    throw new Error(`expected ${selector} to exist`);
  }
  return element;
}

describe('investigation report html renderer document contract', () => {
  it('produces byte-identical output for the same payload', async () => {
    const first = await investigationReportHtmlRenderer.render(
      PAYLOAD,
      CONTEXT,
    );
    const second = await investigationReportHtmlRenderer.render(
      PAYLOAD,
      CONTEXT,
    );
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
  });

  it('declares the document language from the payload and defaults to english', async () => {
    const localized = await renderHtml({ ...PAYLOAD, lang: 'vi' });
    expect(
      openDocument(localized).document.documentElement.getAttribute('lang'),
    ).toBe('vi');
    expect(
      openDocument(await renderHtml()).document.documentElement.getAttribute(
        'lang',
      ),
    ).toBe('en');
  });

  it('escapes the artifact title', async () => {
    const html = await investigationReportHtmlRenderer.render(PAYLOAD, {
      ...CONTEXT,
      artifactTitle: 'A < B & C',
    });
    expect(new TextDecoder().decode(html.bytes)).toContain(
      '<title>A &lt; B &amp; C</title>',
    );
  });
});

describe('investigation report html renderer executed runtime', () => {
  it('renders the problem, timeline and stats without page errors', async () => {
    const html = await renderHtml();
    const { document, pageErrors } = openDocument(html);
    expect(document.querySelector('h1')?.textContent).toBe(
      'Sidecar mismatch in artifact publication',
    );
    expect(document.querySelector('.va-stats')?.textContent).toBe(
      '2 claims, 1 verified, 1 hypothesis.',
    );
    expect(document.querySelector('.va-problem-impact')?.textContent).toBe(
      'Impact: Consumers read a sidecar that did not match the artifact.',
    );
    const entries = document.querySelectorAll('.va-timeline-entry');
    expect(entries).toHaveLength(2);
    expect(entries[0]?.querySelector('.va-badge')?.textContent).toBe(
      'detection',
    );
    expect(entries[1]?.querySelector('.va-badge')?.textContent).toBe(
      'diagnosis',
    );
    expect(entries[0]?.querySelector('.va-timeline-time')?.textContent).toBe(
      '2026-12-10T09:00:00.000Z',
    );
    expect(document.querySelector('.va-timeline-actor')?.textContent).toBe(
      'Actor: preview pipeline',
    );
    expect(pageErrors).toEqual([]);
  });

  it('renders observations with their evidence and citations', async () => {
    const html = await renderHtml();
    const { document } = openDocument(html);
    const observation = mustElement(document, '.va-observation');
    expect(observation.querySelector('.va-observation-id')?.textContent).toBe(
      'rename-order',
    );
    expect(observation.querySelector('.va-evidence-ref')?.textContent).toBe(
      'src/domain/sidecar.ts',
    );
    const citeButton = mustElement(observation, '.va-cite');
    expect(citeButton.textContent).toBe('[1] publish-module');
    citeButton.click();
    expect(citeButton.getAttribute('aria-expanded')).toBe('true');
    expect(
      observation.querySelector('.va-cite-card')?.hasAttribute('hidden'),
    ).toBe(false);
  });

  it('renders experiments with outcomes linked to their hypothesis', async () => {
    const html = await renderHtml();
    const { document } = openDocument(html);
    const experiment = mustElement(document, '.va-experiment');
    expect(experiment.querySelector('.va-badge')?.textContent).toBe(
      'confirmed',
    );
    expect(experiment.querySelector('.va-experiment-id')?.textContent).toBe(
      'inject-rename-failure',
    );
    expect(experiment.querySelector('h3')?.textContent).toBe(
      'Does renaming the output first keep the pair consistent?',
    );
    expect(experiment.querySelector('.va-experiment-row')?.textContent).toBe(
      'Method: Failure injection around the rename step.',
    );
    expect(experiment.querySelector('.va-claim-target')?.textContent).toBe(
      'hypothesis rename-window',
    );
  });

  it('renders the root cause and resolution sections', async () => {
    const html = await renderHtml();
    const { document } = openDocument(html);
    expect(
      document.querySelector('.va-root-cause-narrative')?.textContent,
    ).toBe(
      'The sidecar was renamed before the output, so an interruption publishes a stale pair.',
    );
    expect(
      document.querySelector('.va-root-cause-targets .va-claim-target')
        ?.textContent,
    ).toBe('rename-window');
    expect(
      document.querySelector('.va-resolution-head .va-badge')?.textContent,
    ).toBe('resolved');
    expect(document.querySelector('.va-resolution-summary')?.textContent).toBe(
      'The output is renamed before the sidecar in the publish step.',
    );
  });

  it('renders follow-ups with status, owner and tracking', async () => {
    const html = await renderHtml();
    const { document } = openDocument(html);
    const followUp = mustElement(document, '.va-follow-up');
    expect(followUp.querySelector('.va-badge')?.textContent).toBe('done');
    expect(followUp.querySelector('.va-follow-up-action')?.textContent).toBe(
      'Keep a regression test asserting the rename order.',
    );
    const meta = [...followUp.querySelectorAll('.va-follow-up-meta')].map(
      (element) => element.textContent,
    );
    expect(meta).toEqual(['owner visual-artifacts', 'PR 19']);
  });

  it('filters claims by kind and shows an empty state', async () => {
    const html = await renderHtml();
    const { dom, document } = openDocument(html);
    const selects =
      document.querySelectorAll<HTMLSelectElement>('.va-filter select');
    expect(selects).toHaveLength(3);
    const cards = document.querySelectorAll<HTMLElement>('article.va-claim');
    expect(cards).toHaveLength(2);
    expect(document.querySelector('.va-result-count')?.textContent).toBe(
      '2 of 2 claims shown.',
    );
    selects.item(0).value = 'fact';
    selects
      .item(0)
      .dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    expect(cards[0]?.hidden).toBe(true);
    expect(cards[1]?.hidden).toBe(false);
    expect(document.querySelector('.va-result-count')?.textContent).toBe(
      '1 of 2 claims shown.',
    );
    const search = mustElement(
      document,
      '.va-filter-search input',
    ) as HTMLInputElement;
    search.value = 'zzz';
    search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    expect(document.querySelector('.va-result-count')?.textContent).toBe(
      '0 of 2 claims shown.',
    );
    expect(mustElement(document, '.va-empty').hidden).toBe(false);
  });

  it('renders sources and limitations', async () => {
    const html = await renderHtml();
    const { document } = openDocument(html);
    expect(document.querySelectorAll('.va-source')).toHaveLength(2);
    expect(document.querySelector('.va-limitation')?.textContent).toBe(
      'The failure injection ran only on the local workspace path.',
    );
  });

  it('renders url evidence as a guarded external citation link', async () => {
    const html = await renderHtml({
      ...PAYLOAD,
      observations: [
        {
          ...firstObservation(),
          evidence: [{ kind: 'url', ref: 'https://example.test/report' }],
        },
      ],
    });
    const { document } = openDocument(html);
    const anchor = document.querySelector('.va-observation .va-evidence-ref a');
    expect(anchor?.getAttribute('href')).toBe('https://example.test/report');
    expect(anchor?.getAttribute('target')).toBe('_blank');
    expect(anchor?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(anchor?.textContent).toBe('https://example.test/report');
  });

  it('keeps non-http evidence refs as plain code text', async () => {
    const html = await renderHtml({
      ...PAYLOAD,
      observations: [
        {
          ...firstObservation(),
          evidence: [{ kind: 'file', ref: 'src/ingest.go' }],
        },
      ],
    });
    const { document } = openDocument(html);
    expect(
      document.querySelector('.va-observation .va-evidence-ref a'),
    ).toBeNull();
    expect(
      document.querySelector('.va-observation .va-evidence-ref')?.textContent,
    ).toBe('src/ingest.go');
  });
});

describe('investigation report html renderer failure contract', () => {
  it('rejects a payload that violates the investigation report schema', () => {
    expect(() =>
      investigationReportHtmlRenderer.render(
        { ...PAYLOAD, timeline: [] },
        CONTEXT,
      ),
    ).toThrow(/investigation-report payload does not match its schema/u);
  });
});
