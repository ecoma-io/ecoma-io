import { describe, expect, it } from 'vitest';

import { CANONICAL_CSP } from '../domain/html';
import type { RenderContext } from '../domain/types';
import { lessonArtifactType } from '../domain/types/lesson';
import { LEARNING_RUNTIME_JS } from './learning-shell';
import {
  click,
  memoryStorage,
  mustElement,
  openLearningDocument,
  throwingStorage,
} from './learning-shell.test';
import { lessonHtmlRenderer } from './lesson-html';

const CONTEXT: RenderContext = {
  artifactType: 'lesson',
  artifactTitle: 'Reading the artifact publication path',
  schemaVersion: 1,
  payloadSchemaVersion: 1,
  generatorVersion: '0.4.0',
  workspaceRoot: '/workspace',
};

const PAYLOAD = lessonArtifactType.fixtures[0];

async function renderHtml(payload: unknown = PAYLOAD): Promise<string> {
  const rendered = await lessonHtmlRenderer.render(payload, CONTEXT);
  expect(rendered.formatId).toBe('html');
  expect(rendered.sidecarPatch).toEqual({});
  return new TextDecoder().decode(rendered.bytes);
}

function readConfig(document: Document): Record<string, unknown> {
  return JSON.parse(
    mustElement(document, '#va-learning-config').textContent,
  ) as Record<string, unknown>;
}

function mustTextArea(root: ParentNode, selector: string): HTMLTextAreaElement {
  const textarea = root.querySelector<HTMLTextAreaElement>(selector);
  if (textarea === null) {
    throw new Error(`expected ${selector} to exist`);
  }
  return textarea;
}

describe('lesson html renderer document contract', () => {
  it('produces byte-identical output for the same payload', async () => {
    const first = await lessonHtmlRenderer.render(PAYLOAD, CONTEXT);
    const second = await lessonHtmlRenderer.render(PAYLOAD, CONTEXT);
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

  it('embeds the lesson shell config with the content key', async () => {
    const { document } = openLearningDocument(await renderHtml());
    const config = readConfig(document);
    expect(config).toMatchObject({
      mode: 'lesson',
      artifactType: 'lesson',
      storagePrefix: 'va-learning',
      masteryPercentage: 80,
    });
    expect(String(config.contentKey)).toMatch(/^[0-9a-f]{8}$/u);
  });

  it('rejects a payload that violates the lesson schema', async () => {
    await expect(
      lessonHtmlRenderer.render({ title: 'Broken', sections: [] }, CONTEXT),
    ).rejects.toThrow(/lesson payload does not match its schema/u);
  });
});

describe('lesson html renderer executed runtime', () => {
  it('renders the header, objectives and progress chip without page errors', async () => {
    const { document, pageErrors } = openLearningDocument(await renderHtml());
    expect(document.querySelector('h1')?.textContent).toBe(
      'Reading the artifact publication path',
    );
    expect(document.querySelectorAll('.va-objectives li')).toHaveLength(2);
    expect(document.querySelector('.va-chip')?.textContent).toBe(
      '1 of 2 sections (50%)',
    );
    expect(document.querySelector('.va-nav-status')?.textContent).toBe(
      'Section 1 of 2',
    );
    expect(mustElement(document, '.va-notice').hidden).toBe(true);
    const announcer = document.querySelector('#va-root > .va-visually-hidden');
    expect(announcer?.getAttribute('role')).toBe('status');
    expect(announcer?.getAttribute('aria-live')).toBe('polite');
    expect(pageErrors).toEqual([]);
  });

  it('steps a walkthrough with line highlights and persists the furthest step', async () => {
    const storage = memoryStorage();
    const first = openLearningDocument(await renderHtml(), storage);
    click(
      first.window,
      mustElement(first.document, '.va-nav .va-button-primary'),
    );
    const walkthrough = mustElement(first.document, '.va-walkthrough');
    expect(walkthrough.querySelector('.va-step-index')?.textContent).toBe(
      'Step 1 of 2: Publish the output',
    );
    const lines = walkthrough.querySelectorAll('.va-code-line');
    expect(lines).toHaveLength(3);
    expect(lines[0]?.className).toContain('va-code-line-active');
    expect(lines[1]?.className).toContain('va-code-line-active');
    expect(lines[2]?.className).not.toContain('va-code-line-active');
    click(
      first.window,
      mustElement(walkthrough, '.va-controls .va-button-primary'),
    );
    expect(walkthrough.querySelector('.va-step-index')?.textContent).toBe(
      'Step 2 of 2: Close the pair',
    );
    expect(lines[2]?.className).toContain('va-code-line-active');
    expect(lines[0]?.className).not.toContain('va-code-line-active');

    const second = openLearningDocument(await renderHtml(), storage);
    click(
      second.window,
      mustElement(second.document, '.va-nav .va-button-primary'),
    );
    const resumed = mustElement(second.document, '.va-walkthrough');
    expect(resumed.querySelector('.va-step-index')?.textContent).toBe(
      'Step 2 of 2: Close the pair',
    );
  });

  it('labels the simulated terminal as an authored transcript', async () => {
    const { document, window } = openLearningDocument(await renderHtml());
    click(window, mustElement(document, '.va-nav .va-button-primary'));
    const terminal = mustElement(document, '.va-terminal');
    expect(terminal.getAttribute('aria-label')).toBe('Verify the pair');
    expect(terminal.querySelector('.va-terminal-label')?.textContent).toBe(
      'Simulated session — authored transcript, not live execution.',
    );
    expect(terminal.querySelector('.va-terminal-command')?.textContent).toBe(
      '$ visual-artifacts validate map.html',
    );
    expect(mustElement(terminal, '.va-terminal-step').hidden).toBe(false);
    const next = mustElement(terminal, '.va-button-primary');
    expect(next.hidden).toBe(true);
  });

  it('toggles a reveal with aria-expanded and restores the revealed state', async () => {
    const storage = memoryStorage();
    const first = openLearningDocument(await renderHtml(), storage);
    click(
      first.window,
      mustElement(first.document, '.va-nav .va-button-primary'),
    );
    const toggle = mustElement(first.document, '.va-reveal .va-button');
    const detailId = toggle.getAttribute('aria-controls') ?? '';
    const detail = mustElement(first.document, `#${detailId}`);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(detail.hidden).toBe(true);
    click(first.window, toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.textContent).toBe('Hide');
    expect(detail.hidden).toBe(false);

    const second = openLearningDocument(await renderHtml(), storage);
    click(
      second.window,
      mustElement(second.document, '.va-nav .va-button-primary'),
    );
    const restored = mustElement(second.document, '.va-reveal .va-button');
    expect(restored.getAttribute('aria-expanded')).toBe('true');
    expect(restored.textContent).toBe('Hide');
  });

  it('scores an inline knowledge check with feedback and explanation', async () => {
    const { document, window } = openLearningDocument(await renderHtml());
    const quiz = mustElement(document, '.va-quiz');
    const questions = quiz.querySelectorAll('.va-question');
    expect(questions).toHaveLength(2);
    const first = questions[0] as HTMLElement;
    const correct = first.querySelector(
      'input[value="missing-sidecar"]',
    ) as HTMLInputElement;
    correct.checked = true;
    correct.dispatchEvent(new window.Event('change', { bubbles: true }));
    click(window, mustElement(first, '.va-button-primary'));
    expect(first.querySelector('.va-result-correct')?.textContent).toBe(
      'Correct.',
    );
    expect(first.querySelector('.va-explanation')?.textContent).toBe(
      'Output first, sidecar second: interruption degrades to a missing sidecar that the validator reports.',
    );
    expect(quiz.querySelector('.va-quiz-summary')?.textContent).toBe(
      'Score: 1 of 2 points (50%)',
    );
  });

  it('navigates sections with keyboard arrows and focuses the heading', async () => {
    const { document, window } = openLearningDocument(await renderHtml());
    document.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    expect(document.querySelector('.va-section-heading')?.textContent).toBe(
      'Walk the code path',
    );
    expect(document.querySelector('.va-nav-status')?.textContent).toBe(
      'Section 2 of 2',
    );
    expect(
      (document.activeElement as HTMLElement | null)?.classList.contains(
        'va-section-heading',
      ),
    ).toBe(true);
    expect(document.activeElement?.getAttribute('tabindex')).toBe('-1');
    document.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
    );
    expect(document.querySelector('.va-section-heading')?.textContent).toBe(
      'Why the publication order matters',
    );
  });

  it('shows the degradation notice when browser storage rejects writes', async () => {
    const { document } = openLearningDocument(
      await renderHtml(),
      throwingStorage('save'),
    );
    const notice = mustElement(document, '.va-notice');
    expect(notice.hidden).toBe(false);
    expect(notice.textContent).toBe(
      'Progress for this session only (browser storage unavailable).',
    );
  });

  it('exports progress through a copy panel closable with the escape key', async () => {
    const { document, window } = openLearningDocument(await renderHtml());
    const bar = mustElement(document, '.va-actions');
    const copyButton = mustElement(bar, '.va-button');
    click(window, copyButton);
    const panel = mustElement(document, '.va-copy-panel');
    const textarea = mustTextArea(panel, 'textarea');
    expect(textarea.value).toContain('"sectionsVisited"');
    panel.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(document.querySelector('.va-copy-panel')).toBeNull();
    expect(document.activeElement).toBe(copyButton);
  });
});

const DIAGRAM_BLOCK = {
  kind: 'diagram',
  caption: 'The publication order, end to end.',
  diagram: {
    title: 'Publication path',
    nodes: [
      { id: 'source', label: 'Source', kind: 'file', sublabel: 'JSON' },
      { id: 'builder', label: 'Builder', description: 'Lays out the scene.' },
      { id: 'output', label: 'Output' },
    ],
    edges: [
      { from: 'source', to: 'builder', variant: 'emphasis' },
      { from: 'builder', to: 'output', label: 'writes' },
    ],
    boundaries: [{ id: 'cli', label: 'CLI', contains: ['source', 'builder'] }],
  },
} as const;

function payloadWithDiagram(): unknown {
  return payloadWithDiagramBlock(JSON.parse(JSON.stringify(DIAGRAM_BLOCK)));
}

function payloadWithDiagramBlock(block: unknown): unknown {
  const payload = JSON.parse(JSON.stringify(PAYLOAD)) as {
    sections: { blocks: unknown[] }[];
  };
  const section = payload.sections[0];
  if (section === undefined) {
    throw new Error('lesson fixture is missing its first section');
  }
  section.blocks.push(block);
  return payload;
}

const SEQUENCE_BLOCK = {
  kind: 'sequence',
  caption: 'Each interruption leaves a detectable state.',
  sequence: {
    title: 'Validate handshake',
    participants: [
      { id: 'cli', label: 'CLI', sublabel: 'tsx' },
      { id: 'validator', label: 'Validator' },
    ],
    messages: [
      { from: 'cli', to: 'validator', label: 'validate output' },
      { from: 'validator', to: 'cli', label: 'findings', variant: 'return' },
    ],
  },
} as const;

describe('lesson html renderer diagram blocks', () => {
  it('embeds a scene template keyed to the diagram block', async () => {
    const html = await renderHtml(payloadWithDiagram());
    const { document } = openLearningDocument(html);
    const template = mustElement(document, 'template[data-va-diagram-scene]');
    const sceneKey = template.getAttribute('data-va-diagram-scene') ?? '';
    expect(sceneKey).toMatch(/^d[0-9a-f]{8}$/u);
    expect(template.innerHTML).toContain('class="va-node"');
    expect(template.innerHTML).toContain('va-boundary');
    const viewport = mustElement(document, '.va-diagram-viewport');
    expect(viewport.getAttribute('data-scene')).toBe(`diagram-${sceneKey}`);
    expect(mustElement(document, '.va-diagram-title').textContent).toBe(
      'Publication path',
    );
    expect(mustElement(document, '.va-diagram-caption').textContent).toBe(
      'The publication order, end to end.',
    );
  });

  it('mounts the scene through the graph runtime with working zoom', async () => {
    const { document, window, pageErrors } = openLearningDocument(
      await renderHtml(payloadWithDiagram()),
    );
    const viewport = mustElement(document, '.va-diagram-viewport');
    expect(viewport.querySelectorAll('g.va-node')).toHaveLength(3);
    const world = mustElement(viewport, '[data-world]');
    expect(world.getAttribute('transform')).toBe('translate(0 0) scale(1)');
    const zoom = mustElement(document, '.va-diagram-head .va-zoom');
    const buttons = zoom.querySelectorAll('button');
    expect(buttons).toHaveLength(3);
    click(window, buttons[0] as HTMLElement);
    expect(world.getAttribute('transform')).toBe('translate(0 0) scale(1.2)');
    expect(pageErrors).toEqual([]);
  });

  it('rejects a diagram block whose payload violates the diagram schema', async () => {
    const broken = JSON.parse(JSON.stringify(DIAGRAM_BLOCK)) as Record<
      string,
      unknown
    >;
    broken.diagram = { title: 'Broken', nodes: [], edges: [] };
    await expect(
      lessonHtmlRenderer.render(payloadWithDiagramBlock(broken), CONTEXT),
    ).rejects.toThrow(
      /lesson payload does not match its schema: \/sections\/0\/blocks\/3\/diagram\/nodes must NOT have fewer than 1 items/u,
    );
  });
});

describe('lesson html renderer sequence blocks', () => {
  it('embeds a sequence template keyed to the block', async () => {
    const html = await renderHtml(
      payloadWithDiagramBlock(JSON.parse(JSON.stringify(SEQUENCE_BLOCK))),
    );
    const { document } = openLearningDocument(html);
    const template = mustElement(document, 'template[data-va-diagram-scene]');
    const sceneKey = template.getAttribute('data-va-diagram-scene') ?? '';
    expect(sceneKey).toMatch(/^s[0-9a-f]{8}$/u);
    expect(template.innerHTML).toContain('va-lifeline');
    expect(template.innerHTML).toContain('va-activation');
    const viewport = mustElement(document, '.va-diagram-viewport');
    expect(viewport.getAttribute('data-scene')).toBe(`sequence-${sceneKey}`);
    expect(mustElement(document, '.va-diagram-title').textContent).toBe(
      'Validate handshake',
    );
    expect(mustElement(document, '.va-diagram-caption').textContent).toBe(
      'Each interruption leaves a detectable state.',
    );
  });

  it('mounts the sequence through the graph runtime with working zoom', async () => {
    const { document, window, pageErrors } = openLearningDocument(
      await renderHtml(
        payloadWithDiagramBlock(JSON.parse(JSON.stringify(SEQUENCE_BLOCK))),
      ),
    );
    const viewport = mustElement(document, '.va-diagram-viewport');
    expect(viewport.querySelectorAll('g.va-node')).toHaveLength(2);
    expect(viewport.querySelectorAll('path[data-edge]')).toHaveLength(2);
    const world = mustElement(viewport, '[data-world]');
    expect(world.getAttribute('transform')).toBe('translate(0 0) scale(1)');
    const zoom = mustElement(document, '.va-diagram-head .va-zoom');
    const buttons = zoom.querySelectorAll('button');
    expect(buttons).toHaveLength(3);
    click(window, buttons[0] as HTMLElement);
    expect(world.getAttribute('transform')).toBe('translate(0 0) scale(1.2)');
    expect(pageErrors).toEqual([]);
  });

  it('rejects a sequence block whose payload violates the sequence schema', async () => {
    const broken = JSON.parse(JSON.stringify(SEQUENCE_BLOCK)) as Record<
      string,
      unknown
    >;
    broken.sequence = {
      title: 'Broken',
      participants: [{ id: 'only', label: 'Only' }],
      messages: [],
    };
    await expect(
      lessonHtmlRenderer.render(payloadWithDiagramBlock(broken), CONTEXT),
    ).rejects.toThrow(
      /lesson payload does not match its schema: \/sections\/0\/blocks\/3\/sequence\/participants must NOT have fewer than 2 items/u,
    );
  });
});
