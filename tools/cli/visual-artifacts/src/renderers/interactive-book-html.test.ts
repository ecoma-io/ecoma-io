import { describe, expect, it } from 'vitest';

import { CANONICAL_CSP } from '../domain/html';
import type { RenderContext } from '../domain/types';
import { interactiveBookArtifactType } from '../domain/types/interactive-book';
import { LEARNING_RUNTIME_JS } from './learning-shell';
import {
  click,
  memoryStorage,
  mustElement,
  openLearningDocument,
} from './learning-shell.test';
import { interactiveBookHtmlRenderer } from './interactive-book-html';

const CONTEXT: RenderContext = {
  artifactType: 'interactive-book',
  artifactTitle: 'Standalone artifact reader',
  schemaVersion: 1,
  payloadSchemaVersion: 1,
  generatorVersion: '0.4.0',
  workspaceRoot: '/workspace',
};

const PAYLOAD = interactiveBookArtifactType.fixtures[0];

async function renderHtml(payload: unknown = PAYLOAD): Promise<string> {
  const rendered = await interactiveBookHtmlRenderer.render(payload, CONTEXT);
  expect(rendered.formatId).toBe('html');
  expect(rendered.sidecarPatch).toEqual({});
  return new TextDecoder().decode(rendered.bytes);
}

function readConfig(document: Document): Record<string, unknown> {
  return JSON.parse(
    mustElement(document, '#va-learning-config').textContent,
  ) as Record<string, unknown>;
}

describe('interactive book html renderer document contract', () => {
  it('produces byte-identical output for the same payload', async () => {
    const first = await interactiveBookHtmlRenderer.render(PAYLOAD, CONTEXT);
    const second = await interactiveBookHtmlRenderer.render(PAYLOAD, CONTEXT);
    expect(Buffer.from(first.bytes).equals(Buffer.from(second.bytes))).toBe(
      true,
    );
  });

  it('embeds the canonical CSP in the document head', async () => {
    const { document } = openLearningDocument(await renderHtml());
    const meta = document.querySelector(
      'meta[http-equiv="Content-Security-Policy"]',
    );
    expect(meta?.getAttribute('content')).toBe(CANONICAL_CSP);
    expect(meta?.closest('head')).not.toBeNull();
  });

  it('ships the identical learning runtime across types', async () => {
    const html = await renderHtml();
    expect(html.includes(LEARNING_RUNTIME_JS)).toBe(true);
  });

  it('embeds the book shell config', async () => {
    const { document } = openLearningDocument(await renderHtml());
    const config = readConfig(document);
    expect(config).toMatchObject({
      mode: 'book',
      artifactType: 'interactive-book',
      storagePrefix: 'va-learning',
    });
    expect(String(config.contentKey)).toMatch(/^[0-9a-f]{8}$/u);
  });

  it('rejects a payload that violates the book schema', async () => {
    await expect(
      interactiveBookHtmlRenderer.render(
        { title: 'Broken', chapters: [] },
        CONTEXT,
      ),
    ).rejects.toThrow(/interactive-book payload does not match its schema/u);
  });
});

describe('interactive book html renderer executed runtime', () => {
  it('renders the table of contents and the first section', async () => {
    const { document, pageErrors } = openLearningDocument(await renderHtml());
    expect(document.querySelector('h1')?.textContent).toBe(
      'Standalone artifact reader',
    );
    expect(document.querySelector('.va-toc-title')?.textContent).toBe(
      'Contents',
    );
    expect(
      Array.from(document.querySelectorAll('.va-toc-chapter')).map(
        (chapter) => chapter.textContent,
      ),
    ).toEqual(['Reading an artifact', 'Verifying and sharing']);
    expect(document.querySelectorAll('.va-toc-section')).toHaveLength(2);
    expect(document.querySelector('.va-section-heading')?.textContent).toBe(
      'One file, no runtime',
    );
    expect(document.querySelector('.va-chip')?.textContent).toBe(
      '1 of 2 sections · 1 of 2 chapters',
    );
    expect(pageErrors).toEqual([]);
  });

  it('switches sections from the table of contents with aria-current', async () => {
    const { document, window } = openLearningDocument(await renderHtml());
    const buttons = document.querySelectorAll<HTMLElement>('.va-toc-section');
    click(window, buttons[1] as HTMLElement);
    expect(document.querySelector('.va-section-heading')?.textContent).toBe(
      'Validate before you trust',
    );
    expect(buttons[0]?.getAttribute('aria-current')).toBe('false');
    expect(buttons[1]?.getAttribute('aria-current')).toBe('true');
    expect(document.querySelector('.va-chip')?.textContent).toBe(
      '2 of 2 sections · 2 of 2 chapters',
    );
  });

  it('navigates sections with keyboard arrows', async () => {
    const { document, window } = openLearningDocument(await renderHtml());
    document.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    expect(document.querySelector('.va-section-heading')?.textContent).toBe(
      'Validate before you trust',
    );
    document.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
    );
    expect(document.querySelector('.va-section-heading')?.textContent).toBe(
      'One file, no runtime',
    );
  });

  it('resumes at the first unvisited section', async () => {
    const storage = memoryStorage();
    openLearningDocument(await renderHtml(), storage);
    const second = openLearningDocument(await renderHtml(), storage);
    expect(
      second.document.querySelector('.va-section-heading')?.textContent,
    ).toBe('Validate before you trust');
  });

  it('scores the sharing knowledge check with pass feedback', async () => {
    const { document, window } = openLearningDocument(await renderHtml());
    click(
      window,
      document.querySelectorAll<HTMLElement>(
        '.va-toc-section',
      )[1] as HTMLElement,
    );
    const quiz = mustElement(document, '.va-quiz');
    const checkboxes = quiz.querySelectorAll<HTMLInputElement>('input');
    expect(checkboxes).toHaveLength(3);
    for (const option of ['hash-binding', 'metadata-binding']) {
      const input = quiz.querySelector<HTMLInputElement>(
        `input[value="${option}"]`,
      );
      if (input === null) {
        throw new Error(`expected option ${option}`);
      }
      input.checked = true;
      input.dispatchEvent(new window.Event('change', { bubbles: true }));
    }
    click(window, mustElement(quiz, '.va-button-primary'));
    expect(quiz.querySelector('.va-result-correct')?.textContent).toBe(
      'Correct.',
    );
    expect(quiz.querySelector('.va-quiz-summary')?.textContent).toBe(
      'Score: 1 of 1 points (100%) — passed',
    );
  });
});
