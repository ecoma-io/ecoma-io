import { JSDOM, VirtualConsole, type JSDOMOptions } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { GENERATOR_NAME, GENERATOR_VERSION } from '../domain/versions';
import type { EmbeddedMetadata, RenderContext } from '../domain/types';
import {
  prWalkthroughArtifactType,
  type PrWalkthroughPayload,
} from '../domain/types/pr-walkthrough';
import { htmlOutputValidator } from '../validators/html';
import { prWalkthroughHtmlRenderer } from './pr-walkthrough-html';

const CONTEXT: RenderContext = {
  artifactType: 'pr-walkthrough',
  artifactTitle: 'Walkthrough: artifact registry validation',
  schemaVersion: 1,
  payloadSchemaVersion: 1,
  generatorVersion: GENERATOR_VERSION,
  workspaceRoot: '/workspace',
};

const METADATA: EmbeddedMetadata = {
  schema_version: 1,
  artifact_type: 'pr-walkthrough',
  generator: GENERATOR_NAME,
  generator_version: GENERATOR_VERSION,
  payload_schema_version: 1,
};

const GH_API = { kind: 'verified', method: 'gh-api' } as const;
const AUTHORED = { kind: 'authored', method: 'agent-reasoning' } as const;

type DeepMutable<T> = T extends readonly (infer Row)[]
  ? DeepMutable<Row>[]
  : T extends object
    ? { -readonly [Key in keyof T]: DeepMutable<T[Key]> }
    : T;

function fixture(): DeepMutable<PrWalkthroughPayload> {
  const value = prWalkthroughArtifactType.fixtures[0];
  return structuredClone(value) as DeepMutable<PrWalkthroughPayload>;
}

function fullPayload(): PrWalkthroughPayload {
  const payload = fixture();
  payload.title = 'Walkthrough: registry and type wiring';
  payload.pr = {
    ...payload.pr,
    platform: 'github',
    repository: 'ecoma-io/sabrefish',
    number: 24,
  };
  payload.facts.gh = {
    collected: true,
    pr: {
      number: 24,
      title: 'Add pr-walkthrough artifact type',
      url: 'https://github.com/ecoma-io/sabrefish/pull/24',
      author_login: 'johnitvn',
      state: 'open',
      is_draft: false,
      base_ref: 'main',
      head_ref: 'va/feature-impl',
      review_decision: 'REVIEW_REQUIRED',
    },
    reviews: {
      rows: [
        {
          id: 'rev-001',
          author_login: 'ada',
          state: 'CHANGES_REQUESTED',
          submitted_at: '2026-12-09T15:00:00Z',
          body_excerpt: 'Please add a collector test before merge.',
        },
      ],
      provenance: GH_API,
    },
    comments: {
      rows: [
        {
          id: 'cmt-001',
          author_login: 'grace',
          body_excerpt: 'The schema looks good to me overall.',
        },
      ],
      provenance: GH_API,
    },
    checks: {
      rows: [
        { id: 'ci/unit', name: 'ci/unit', bucket: 'pass', workflow: 'ci' },
        { id: 'ci/lint', name: 'ci/lint', bucket: 'fail', workflow: 'ci' },
      ],
      provenance: GH_API,
    },
  };
  payload.facts.files.rows = [
    ...payload.facts.files.rows,
    {
      path: 'tools/cli/visual-artifacts/src/sources/git-pr.ts',
      status: 'added',
      additions: 300,
      deletions: 0,
      binary: false,
      directory: 'tools/cli/visual-artifacts/src/sources',
      has_hunks: false,
    },
  ];
  mustAt(payload.facts.focus_files.rows, 0, 'the focus file row').truncated =
    true;
  payload.facts.focus_files.rows = [
    ...payload.facts.focus_files.rows,
    {
      path: 'tools/cli/visual-artifacts/src/sources/git-pr.ts',
      status: 'added',
      truncated: false,
      hunks: [],
    },
  ];
  const findings = mustFindings(payload);
  findings.rows = [
    ...findings.rows,
    {
      id: 'F-002',
      title: 'Lint check is failing on the branch',
      detail: 'The gh check ci/lint reports a failing bucket on the head.',
      severity: 'major',
      confidence: 'high',
      status: 'open',
      areas: ['stability'],
      evidence: [{ kind: 'gh', resource: 'check', id: 'ci/lint' }],
      suggestion: 'Run the lint target and commit the formatting fixes.',
    },
  ];
  payload.interpretation.walkthrough = {
    rows: [
      {
        step: 1,
        title: 'Start at the registry import',
        text: 'The single modified registry line is where the type is wired.',
        paths: ['tools/cli/visual-artifacts/src/domain/registry.ts'],
        finding_ids: ['F-001'],
      },
      {
        step: 2,
        title: 'Read the collected checks',
        text: 'The gh check buckets show one failing pipeline to triage.',
        finding_ids: ['F-002'],
      },
    ],
    provenance: AUTHORED,
  };
  payload.interpretation.file_intents = {
    rows: [
      {
        path: 'tools/cli/visual-artifacts/src/domain/registry.ts',
        intent: 'Registers the pr-walkthrough artifact type for builds.',
      },
    ],
    provenance: AUTHORED,
  };
  payload.interpretation.risk = {
    overall: 'typical',
    areas: [
      {
        area: 'verification',
        level: 'medium',
        text: 'The collector has integration coverage but no dedicated unit test yet.',
        evidence: [
          {
            kind: 'diff_hunk',
            path: 'tools/cli/visual-artifacts/src/domain/registry.ts',
            hunk_index: 0,
          },
        ],
      },
    ],
    regression_analysis:
      'A regression would surface as a failed registry lookup during build.',
    rollback_notes: 'Revert the single registry import commit to roll back.',
    provenance: AUTHORED,
  };
  payload.interpretation.verification = {
    commands: [
      {
        name: 'pnpm exec nx test visual-artifacts-cli',
        exit_code: 0,
        note: 'the suite is green on this branch',
      },
    ],
    coverage_notes: 'Collector paths are covered by the integration suite.',
    not_reviewed: ['The gh divergence path was not exercised.'],
    provenance: AUTHORED,
  };
  payload.interpretation.open_questions = [
    'Should the mp4 renderer cover walkthrough playback too?',
  ];
  return payload;
}

function mustAt<T>(values: readonly T[], index: number, label: string): T {
  const value = values[index];
  if (value === undefined) {
    throw new Error(`expected ${label} to exist`);
  }
  return value;
}

function mustFindings(payload: DeepMutable<PrWalkthroughPayload>) {
  const findings = payload.interpretation.findings;
  if (findings === undefined) {
    throw new Error('expected the fixture payload to have findings');
  }
  return findings;
}

async function renderHtml(
  payload: PrWalkthroughPayload = fullPayload(),
): Promise<string> {
  const rendered = await prWalkthroughHtmlRenderer.render(payload, CONTEXT);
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
    beforeParse(window: Window & typeof globalThis) {
      const mediaQueryList = {
        matches: false,
        media: '(prefers-reduced-motion: reduce)',
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      } as unknown as MediaQueryList;
      window.matchMedia = () => mediaQueryList;
      window.HTMLElement.prototype.scrollIntoView = () => undefined;
    },
  } as JSDOMOptions);
  return { dom, document: dom.window.document, pageErrors };
}

function mustElement(root: ParentNode, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector);
  if (element === null) {
    throw new Error(`expected ${selector} to exist`);
  }
  return element;
}

function mustFind<T>(
  values: readonly T[],
  predicate: (value: T) => boolean,
  label: string,
): T {
  const found = values.find(predicate);
  if (found === undefined) {
    throw new Error(`expected ${label} to exist`);
  }
  return found;
}

function click(element: HTMLElement, dom: JSDOM): void {
  element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
}

describe('pr-walkthrough html renderer document contract', () => {
  it('produces byte-identical output for the same payload', async () => {
    const first = await prWalkthroughHtmlRenderer.render(
      fullPayload(),
      CONTEXT,
    );
    const second = await prWalkthroughHtmlRenderer.render(
      fullPayload(),
      CONTEXT,
    );
    expect(Buffer.from(first.bytes).equals(Buffer.from(second.bytes))).toBe(
      true,
    );
  });

  it('passes the html output validator with no findings', async () => {
    const rendered = await prWalkthroughHtmlRenderer.render(
      fullPayload(),
      CONTEXT,
    );
    expect(
      htmlOutputValidator.validate({ ...rendered, sidecarPatch: {} }, METADATA),
    ).toEqual([]);
  });

  it('rejects a payload that violates the pr-walkthrough schema', () => {
    const payload = fullPayload();
    delete (payload as { pr?: unknown }).pr;
    expect(() => prWalkthroughHtmlRenderer.render(payload, CONTEXT)).toThrow(
      /pr-walkthrough payload does not match its schema/u,
    );
  });
});

describe('pr-walkthrough html renderer executed runtime', () => {
  it('renders header facts, sections, diff lines and the footer without page errors', async () => {
    const html = await renderHtml();
    const { document, pageErrors } = openDocument(html);
    expect(document.querySelector('h1')?.textContent).toBe(
      'Walkthrough: registry and type wiring',
    );
    expect(document.querySelector('.va-range')?.textContent).toContain(
      'merge-base 111111111111',
    );
    expect(document.querySelectorAll('.va-stats dd')).toHaveLength(7);
    expect(document.querySelectorAll('.va-toc-link')).toHaveLength(9);
    expect(document.querySelectorAll('article.va-finding')).toHaveLength(2);
    expect(document.querySelectorAll('.va-timeline > li')).toHaveLength(2);
    expect(document.querySelectorAll('.va-diff-line')).toHaveLength(4);
    expect(document.querySelectorAll('.va-step')).toHaveLength(2);
    expect(document.querySelectorAll('.va-subblock h3')).toHaveLength(6);
    expect(document.querySelector('.va-footer .va-trust')?.textContent).toBe(
      'Verified facts are read from git and gh. Authored sections are an agent interpretation and may contain errors; open the evidence and check the cited source before acting on any finding.',
    );
    expect(pageErrors).toEqual([]);
  });

  it('marks a truncated focus file with a warning line', async () => {
    const html = await renderHtml();
    const { document } = openDocument(html);
    const warning = mustElement(document, '.va-diff-row .va-warning');
    expect(warning.textContent).toContain(
      'truncated to fit the payload budget',
    );
  });

  it('renders collected gh checks and the reported verification commands', async () => {
    const html = await renderHtml();
    const { document } = openDocument(html);
    const buckets = Array.from(
      document.querySelectorAll(
        '.va-table .va-chip-bucket-pass, .va-table .va-chip-bucket-fail',
      ),
    );
    expect(buckets.map((bucket) => bucket.textContent)).toEqual([
      'pass',
      'fail',
    ]);
    expect(
      document.querySelector('.va-command-list .va-command')?.textContent,
    ).toBe('pnpm exec nx test visual-artifacts-cli');
    expect(
      document.querySelector('.va-command-list .va-chip-cmd-pass'),
    ).not.toBeNull();
    const notReviewed = document.querySelectorAll('.va-bullets li');
    expect(notReviewed.length).toBeGreaterThanOrEqual(1);
  });

  it('renders the uncollected gh empty state for a local-only range', async () => {
    const html = await renderHtml(fixture());
    const { document } = openDocument(html);
    const empties = Array.from(document.querySelectorAll('.va-empty')).map(
      (node) => node.textContent,
    );
    expect(
      empties.some((text) =>
        text.includes(
          'gh facts were not collected: no pull request number was given',
        ),
      ),
    ).toBe(true);
  });

  it('renders the guided walkthrough empty state when no steps are authored', async () => {
    const html = await renderHtml(fixture());
    const { document } = openDocument(html);
    const empties = Array.from(document.querySelectorAll('.va-empty')).map(
      (node) => node.textContent,
    );
    expect(
      empties.some((text) =>
        text.includes('does not include a guided walkthrough'),
      ),
    ).toBe(true);
  });
});

describe('pr-walkthrough html renderer interactions', () => {
  it('filters findings by severity and search text', async () => {
    const html = await renderHtml();
    const { dom, document } = openDocument(html);
    const section = mustElement(document, '#va-findings');
    const selects = section.querySelectorAll<HTMLSelectElement>('select');
    expect(selects).toHaveLength(2);
    const cards = section.querySelectorAll<HTMLElement>('article.va-finding');
    const count = mustElement(section, '.va-count');
    const severitySelect = mustAt(
      Array.from(selects),
      0,
      'the severity filter select',
    );
    severitySelect.value = 'major';
    severitySelect.dispatchEvent(
      new dom.window.Event('change', { bubbles: true }),
    );
    expect(cards[0]?.hidden).toBe(false);
    expect(cards[1]?.hidden).toBe(true);
    expect(count.textContent).toBe('1 of 2 findings shown.');
    severitySelect.value = 'all';
    severitySelect.dispatchEvent(
      new dom.window.Event('change', { bubbles: true }),
    );
    const search = mustElement(
      section,
      'input[type="search"]',
    ) as HTMLInputElement;
    search.value = 'lint check';
    search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    expect(cards[0]?.hidden).toBe(false);
    expect(cards[1]?.hidden).toBe(true);
    search.value = 'zzz-no-match';
    search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    expect(count.textContent).toBe('0 of 2 findings shown.');
  });

  it('toggles a focus file diff row from the changed files table', async () => {
    const html = await renderHtml();
    const { dom, document } = openDocument(html);
    const section = mustElement(document, '#va-files');
    const toggle = mustElement(section, 'button[aria-controls="va-diff-0"]');
    const diffRow = mustElement(document, '#va-diff-0');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(diffRow.hidden).toBe(true);
    click(toggle, dom);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(diffRow.hidden).toBe(false);
    click(toggle, dom);
    expect(diffRow.hidden).toBe(true);
  });

  it('shows a muted label instead of a diff toggle when focus hunks are absent', async () => {
    const html = await renderHtml();
    const { document } = openDocument(html);
    const section = mustElement(document, '#va-files');
    const row = mustFind(
      Array.from(section.querySelectorAll('tbody tr')),
      (candidate) =>
        !candidate.classList.contains('va-diff-row') &&
        candidate.textContent.includes('src/sources/git-pr.ts'),
      'the git-pr.ts file row',
    );
    expect(row.querySelector('.va-diff-toggle')).toBeNull();
    expect(row.textContent).toContain('no hunks embedded');
  });

  it('steps through the walkthrough with buttons and the J and K keys', async () => {
    const html = await renderHtml();
    const { dom, document } = openDocument(html);
    const section = mustElement(document, '#va-walkthrough');
    const status = mustElement(section, '.va-walk-status');
    const steps = section.querySelectorAll<HTMLElement>('article.va-step');
    const next = mustFind(
      Array.from(section.querySelectorAll('button')),
      (button) => button.textContent === 'Next step',
      'the walkthrough next button',
    );
    const prev = mustFind(
      Array.from(section.querySelectorAll('button')),
      (button) => button.textContent === 'Previous step',
      'the walkthrough previous button',
    );
    expect(status.textContent).toBe(
      'Step 1 of 2: Start at the registry import',
    );
    expect(steps[0]?.getAttribute('data-current')).toBe('true');
    expect(prev.disabled).toBe(true);
    click(next, dom);
    expect(status.textContent).toBe('Step 2 of 2: Read the collected checks');
    expect(steps[0]?.getAttribute('data-current')).toBe('false');
    expect(steps[1]?.getAttribute('data-current')).toBe('true');
    expect(next.disabled).toBe(true);
    document.body.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'k', bubbles: true }),
    );
    expect(status.textContent).toBe(
      'Step 1 of 2: Start at the registry import',
    );
    document.body.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'j', bubbles: true }),
    );
    document.body.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'j', bubbles: true }),
    );
    expect(status.textContent).toBe('Step 2 of 2: Read the collected checks');
  });

  it('opens the evidence drawer and closes it with Escape', async () => {
    const html = await renderHtml();
    const { dom, document } = openDocument(html);
    const backdrop = mustElement(document, '.va-drawer-backdrop');
    expect(backdrop.hidden).toBe(true);
    const evidenceButton = mustElement(
      document,
      '#va-findings .va-evidence-button',
    );
    click(evidenceButton, dom);
    expect(backdrop.hidden).toBe(false);
    expect(mustElement(document, '#va-drawer-title').textContent).toBe(
      'Evidence for F-002',
    );
    document.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'Escape' }),
    );
    expect(backdrop.hidden).toBe(true);
  });

  it('sorts the directory table through the header buttons', async () => {
    const html = await renderHtml();
    const { dom, document } = openDocument(html);
    const section = mustElement(document, '#va-directories');
    const firstCell = () =>
      section.querySelectorAll('tbody td')[0]?.textContent ?? '';
    const headers = section.querySelectorAll<HTMLButtonElement>('th button');
    expect(headers.length).toBe(5);
    click(mustAt(Array.from(headers), 2, 'the files-count header button'), dom);
    expect(section.querySelectorAll('th')[2]?.getAttribute('aria-sort')).toBe(
      'ascending',
    );
    expect(firstCell()).toBe('tools/cli/visual-artifacts/src/domain');
  });
});
