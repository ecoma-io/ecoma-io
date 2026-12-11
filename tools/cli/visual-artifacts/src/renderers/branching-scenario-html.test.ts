import { describe, expect, it } from 'vitest';

import { CANONICAL_CSP } from '../domain/html';
import type { RenderContext } from '../domain/types';
import { branchingScenarioArtifactType } from '../domain/types/branching-scenario';
import { LEARNING_RUNTIME_JS } from './learning-shell';
import {
  click,
  mustElement,
  openLearningDocument,
} from './learning-shell.test';
import { branchingScenarioHtmlRenderer } from './branching-scenario-html';

const CONTEXT: RenderContext = {
  artifactType: 'branching-scenario',
  artifactTitle: 'A failing publication pipeline',
  schemaVersion: 1,
  payloadSchemaVersion: 1,
  generatorVersion: '0.4.0',
  workspaceRoot: '/workspace',
};

const PAYLOAD = branchingScenarioArtifactType.fixtures[0];

async function renderHtml(payload: unknown = PAYLOAD): Promise<string> {
  const rendered = await branchingScenarioHtmlRenderer.render(payload, CONTEXT);
  expect(rendered.formatId).toBe('html');
  expect(rendered.sidecarPatch).toEqual({});
  return new TextDecoder().decode(rendered.bytes);
}

function choiceById(document: Document, id: string): HTMLElement {
  return mustElement(document, `[data-choice="${id}"]`);
}

function continueButton(document: Document): HTMLElement {
  return mustElement(document, '.va-feedback .va-button-primary');
}

describe('branching scenario html renderer document contract', () => {
  it('produces byte-identical output for the same payload', async () => {
    const first = await branchingScenarioHtmlRenderer.render(PAYLOAD, CONTEXT);
    const second = await branchingScenarioHtmlRenderer.render(PAYLOAD, CONTEXT);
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

  it('embeds the scenario shell config with the graph maximum score', async () => {
    const { document } = openLearningDocument(await renderHtml());
    const config = JSON.parse(
      mustElement(document, '#va-learning-config').textContent,
    ) as Record<string, unknown>;
    expect(config).toMatchObject({
      mode: 'scenario',
      artifactType: 'branching-scenario',
      storagePrefix: 'va-learning',
      masteryPercentage: 100,
      maxScore: 7,
    });
  });

  it('rejects a payload that violates the scenario schema', async () => {
    await expect(
      branchingScenarioHtmlRenderer.render(
        { title: 'Broken', start: 'nope', nodes: [] },
        CONTEXT,
      ),
    ).rejects.toThrow(/branching-scenario payload does not match its schema/u);
  });
});

describe('branching scenario html renderer executed runtime', () => {
  it('boots at the start node with choices and the score chip', async () => {
    const { document, pageErrors } = openLearningDocument(await renderHtml());
    expect(document.querySelector('h1')?.textContent).toBe(
      'A failing publication pipeline',
    );
    expect(document.querySelector('.va-node-heading')?.textContent).toBe(
      'Triage the failure',
    );
    expect(document.querySelectorAll('[data-choice]')).toHaveLength(2);
    expect(document.querySelector('.va-chip')?.textContent).toBe(
      'Score 0 of 7',
    );
    const trailItems = document.querySelectorAll('.va-breadcrumb ol li');
    expect(trailItems).toHaveLength(1);
    expect(trailItems[0]?.textContent).toBe('Triage the failure');
    expect(pageErrors).toEqual([]);
  });

  it('disables the sibling choices and records feedback after a pick', async () => {
    const { document, window } = openLearningDocument(await renderHtml());
    click(window, choiceById(document, 'rebuild'));
    const buttons = document.querySelectorAll('[data-choice]');
    for (const button of buttons) {
      expect((button as HTMLButtonElement).disabled).toBe(true);
    }
    const feedback = mustElement(document, '.va-feedback');
    expect(feedback.getAttribute('role')).toBe('status');
    expect(feedback.textContent).toContain(
      'A rebuild re-derives the hash from the bytes it writes, so the pair becomes consistent again.',
    );
    expect(document.querySelector('.va-chip')?.textContent).toBe(
      'Score 2 of 7',
    );
    expect(document.querySelectorAll('.va-breadcrumb ol li')).toHaveLength(1);
    click(window, continueButton(document));
    expect(document.querySelector('.va-node-heading')?.textContent).toBe(
      'The pair is consistent again',
    );
    expect(document.querySelectorAll('.va-breadcrumb ol li')).toHaveLength(2);
    expect(document.querySelector('.va-breadcrumb ol')?.textContent).toContain(
      'Triage the failure / The pair is consistent again',
    );
  });

  it('finishes the best path with a passing score', async () => {
    const { document, window } = openLearningDocument(await renderHtml());
    click(window, choiceById(document, 'rebuild'));
    click(window, continueButton(document));
    click(window, choiceById(document, 'validate-in-ci'));
    click(window, continueButton(document));
    const score = mustElement(document, '.va-scenario-score');
    expect(score.textContent).toBe(
      'Final score: 7 of 7 points (100%) — passed',
    );
    const restartButton = mustElement(document, '.va-scenario .va-button');
    expect(restartButton.textContent).toBe('Restart scenario');
    click(window, restartButton);
    expect(document.querySelector('.va-node-heading')?.textContent).toBe(
      'Triage the failure',
    );
    expect(document.querySelector('.va-chip')?.textContent).toBe(
      'Score 0 of 7',
    );
    expect(document.querySelectorAll('[data-choice]')).toHaveLength(2);
    expect(
      (choiceById(document, 'rebuild') as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('reports a failing score on the weaker path', async () => {
    const { document, window } = openLearningDocument(await renderHtml());
    click(window, choiceById(document, 'edit-sidecar'));
    click(window, continueButton(document));
    expect(document.querySelector('.va-node-heading')?.textContent).toBe(
      'Tampering hides the symptom',
    );
    expect(mustElement(document, '.va-scenario-score').textContent).toBe(
      'Final score: 0 of 7 points (0%) — not passed yet',
    );
  });
});
