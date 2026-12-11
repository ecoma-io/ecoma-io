import { describe, expect, it } from 'vitest';

import { CANONICAL_CSP } from '../domain/html';
import type { RenderContext } from '../domain/types';
import type { QuizPayload } from '../domain/types/quiz';
import { quizArtifactType, parseQuizPayload } from '../domain/types/quiz';
import { LEARNING_RUNTIME_JS } from './learning-shell';
import {
  type MemoryStorage,
  click,
  memoryStorage,
  mustElement,
  openLearningDocument,
} from './learning-shell.test';
import { quizHtmlRenderer } from './quiz-html';

const CONTEXT: RenderContext = {
  artifactType: 'quiz',
  artifactTitle: 'Artifact publication knowledge check',
  schemaVersion: 1,
  payloadSchemaVersion: 1,
  generatorVersion: '0.4.0',
  workspaceRoot: '/workspace',
};

const PAYLOAD = quizArtifactType.fixtures[0];

async function renderHtml(payload: unknown = PAYLOAD): Promise<string> {
  const rendered = await quizHtmlRenderer.render(payload, CONTEXT);
  expect(rendered.formatId).toBe('html');
  expect(rendered.sidecarPatch).toEqual({});
  return new TextDecoder().decode(rendered.bytes);
}

function select(
  window: Window & typeof globalThis,
  question: Element,
  value: string,
): void {
  const input = question.querySelector<HTMLInputElement>(
    `input[value="${value}"]`,
  );
  if (input === null) {
    throw new Error(`expected option ${value}`);
  }
  input.checked = true;
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
}

function questionById(document: Document, id: string): HTMLElement {
  return mustElement(
    document,
    `#va-prompt-artifact-${id}`,
  ).closest<HTMLElement>('.va-question') as HTMLElement;
}

function checkAnswer(
  window: Window & typeof globalThis,
  question: HTMLElement,
): void {
  click(window, mustElement(question, '.va-button-primary'));
}

describe('quiz html renderer document contract', () => {
  it('produces byte-identical output for the same payload', async () => {
    const first = await quizHtmlRenderer.render(PAYLOAD, CONTEXT);
    const second = await quizHtmlRenderer.render(PAYLOAD, CONTEXT);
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

  it('embeds the quiz shell config with retry allowance', async () => {
    const { document } = openLearningDocument(await renderHtml());
    const config = JSON.parse(
      mustElement(document, '#va-learning-config').textContent,
    ) as Record<string, unknown>;
    expect(config).toMatchObject({
      mode: 'quiz',
      artifactType: 'quiz',
      storagePrefix: 'va-learning',
      masteryPercentage: 80,
      allowRetry: true,
    });
  });

  it('rejects a payload that violates the quiz schema', async () => {
    await expect(
      quizHtmlRenderer.render({ title: 'Broken' }, CONTEXT),
    ).rejects.toThrow(/quiz payload does not match its schema/u);
  });
});

describe('quiz html renderer executed runtime', () => {
  it('renders all questions with grouped inputs', async () => {
    const { document, pageErrors } = openLearningDocument(await renderHtml());
    expect(document.querySelector('h1')?.textContent).toBe(
      'Artifact publication knowledge check',
    );
    expect(document.querySelectorAll('.va-question')).toHaveLength(3);
    expect(
      questionById(document, 'runtime-contract').querySelectorAll('input'),
    ).toHaveLength(3);
    const multiple = questionById(document, 'runtime-contract').querySelector(
      'input',
    ) as HTMLInputElement;
    expect(multiple.type).toBe('checkbox');
    const single = questionById(document, 'publish-order').querySelector(
      'input',
    ) as HTMLInputElement;
    expect(single.type).toBe('radio');
    expect(document.querySelector('.va-chip')?.textContent).toBe(
      'Score 0 of 6 points',
    );
    expect(pageErrors).toEqual([]);
  });

  it('scores a fully correct run as passed', async () => {
    const { document, window } = openLearningDocument(await renderHtml());
    select(window, questionById(document, 'publish-order'), 'output-first');
    select(window, questionById(document, 'runtime-contract'), 'no-connect');
    select(
      window,
      questionById(document, 'runtime-contract'),
      'no-remote-code',
    );
    select(window, questionById(document, 'drift-report'), 'false');
    checkAnswer(window, questionById(document, 'publish-order'));
    checkAnswer(window, questionById(document, 'runtime-contract'));
    checkAnswer(window, questionById(document, 'drift-report'));
    expect(document.querySelectorAll('.va-result-correct')).toHaveLength(3);
    expect(document.querySelector('.va-quiz-summary')?.textContent).toBe(
      'Score: 6 of 6 points (100%) — passed',
    );
    expect(document.querySelector('.va-chip')?.textContent).toBe(
      'Score 6 of 6 points',
    );
  });

  it('keeps retrying enabled after a wrong answer by default', async () => {
    const { document, window } = openLearningDocument(await renderHtml());
    const question = questionById(document, 'publish-order');
    select(window, question, 'sidecar-first');
    checkAnswer(window, question);
    expect(question.querySelector('.va-result-incorrect')?.textContent).toBe(
      'Not quite.',
    );
    const stillEnabled = question.querySelector(
      'input[value="output-first"]',
    ) as HTMLInputElement;
    expect(stillEnabled.disabled).toBe(false);
    select(window, question, 'output-first');
    checkAnswer(window, question);
    expect(question.querySelector('.va-result-correct')?.textContent).toBe(
      'Correct.',
    );
    expect(question.querySelector('.va-explanation')?.textContent).toBe(
      'Output first keeps every interrupted state detectable by a missing sidecar.',
    );
    expect(document.querySelector('.va-quiz-summary')?.textContent).toBe(
      'Score: 2 of 6 points (33%)',
    );
  });

  it('locks a wrong answer when retry is not allowed', async () => {
    const strictPayload: QuizPayload = {
      ...parseQuizPayload(PAYLOAD),
      assessment: { masteryPercentage: 80, allowRetry: false },
    };
    const { document, window } = openLearningDocument(
      await renderHtml(parseQuizPayload(strictPayload)),
    );
    const question = questionById(document, 'publish-order');
    select(window, question, 'sidecar-first');
    checkAnswer(window, question);
    const locked = question.querySelector(
      'input[value="output-first"]',
    ) as HTMLInputElement;
    expect(locked.disabled).toBe(true);
    const checkButton = question.querySelector(
      '.va-button-primary',
    ) as HTMLElement;
    expect(checkButton.hidden).toBe(true);
    const untouched = questionById(document, 'drift-report');
    expect(
      (untouched.querySelector('input') as HTMLInputElement).disabled,
    ).toBe(false);
  });

  it('restores answered state and clears it on reset', async () => {
    const storage: MemoryStorage = memoryStorage();
    const first = openLearningDocument(await renderHtml(), storage);
    const question = questionById(first.document, 'publish-order');
    select(first.window, question, 'output-first');
    checkAnswer(first.window, question);
    expect(question.querySelector('.va-result-correct')?.textContent).toBe(
      'Correct.',
    );

    const second = openLearningDocument(await renderHtml(), storage);
    const restored = questionById(second.document, 'publish-order');
    expect(restored.querySelector('.va-result-correct')?.textContent).toBe(
      'Correct.',
    );
    const chosen = restored.querySelector(
      'input[value="output-first"]',
    ) as HTMLInputElement;
    expect(chosen.checked).toBe(true);
    const resetButton = mustElement(
      second.document,
      '.va-actions',
    ).querySelectorAll('.va-button')[1] as HTMLElement;
    expect(resetButton.textContent).toBe('Reset progress');
    click(second.window, resetButton);
    expect(second.document.querySelector('.va-chip')?.textContent).toBe(
      'Score 0 of 6 points',
    );
    const cleared = questionById(
      second.document,
      'publish-order',
    ).querySelector('input[value="output-first"]') as HTMLInputElement;
    expect(cleared.checked).toBe(false);
    expect(second.document.querySelector('.va-quiz-summary')?.textContent).toBe(
      'Score: 0 of 6 points (0%)',
    );
  });
});
