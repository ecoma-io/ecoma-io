import { runCommand } from 'citty';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import app from '../src/index.ts';
import { registerArtifactType, registerRenderer } from '../src/domain/registry';
import { branchingScenarioArtifactType } from '../src/domain/types/branching-scenario';
import { interactiveBookArtifactType } from '../src/domain/types/interactive-book';
import { lessonArtifactType } from '../src/domain/types/lesson';
import { quizArtifactType } from '../src/domain/types/quiz';
import { LEARNING_RUNTIME_JS } from '../src/renderers/learning-shell';
import { branchingScenarioHtmlRenderer } from '../src/renderers/branching-scenario-html';
import { interactiveBookHtmlRenderer } from '../src/renderers/interactive-book-html';
import { lessonHtmlRenderer } from '../src/renderers/lesson-html';
import { quizHtmlRenderer } from '../src/renderers/quiz-html';

const LEARNING_TYPES = [
  {
    typeId: 'lesson',
    entry: lessonArtifactType,
    renderer: lessonHtmlRenderer,
  },
  {
    typeId: 'interactive-book',
    entry: interactiveBookArtifactType,
    renderer: interactiveBookHtmlRenderer,
  },
  {
    typeId: 'branching-scenario',
    entry: branchingScenarioArtifactType,
    renderer: branchingScenarioHtmlRenderer,
  },
  {
    typeId: 'quiz',
    entry: quizArtifactType,
    renderer: quizHtmlRenderer,
  },
] as const;

let logs: string[];

async function runCli(rawArgs: string[]): Promise<void> {
  await runCommand(app, { rawArgs });
}

describe('learning artifact family end-to-end', () => {
  let dir: string;

  beforeAll(() => {
    for (const { entry, renderer } of LEARNING_TYPES) {
      registerArtifactType(entry);
      registerRenderer(renderer);
    }
    dir = mkdtempSync(join(tmpdir(), 'visual-artifacts-learning-'));
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  beforeEach(() => {
    process.exitCode = undefined;
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((...parts: unknown[]) => {
      logs.push(parts.map(String).join(' '));
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });

  it('registers the four learning types and their html renderers', async () => {
    await runCli(['list', '--json']);
    expect(process.exitCode).toBeUndefined();
    const parsed = JSON.parse(logs[0] ?? '{}') as {
      types: { typeId: string }[];
      rendererPairs: { typeId: string; formatId: string }[];
    };
    for (const { typeId } of LEARNING_TYPES) {
      expect(parsed.types.map((type) => type.typeId)).toContain(typeId);
      expect(parsed.rendererPairs).toContainEqual(
        expect.objectContaining({ typeId, formatId: 'html' }),
      );
    }
  });

  for (const { typeId, entry } of LEARNING_TYPES) {
    it(`builds a ${typeId} fixture through the real pipeline with no findings`, async () => {
      const sourcePath = join(dir, `${typeId}-source.json`);
      writeFileSync(
        sourcePath,
        JSON.stringify({
          schema_version: 1,
          artifact_type: typeId,
          payload: entry.fixtures[0],
        }),
      );
      const out = join(dir, `${typeId}.html`);
      await runCli(['build', sourcePath, '--out', out, '--json']);
      expect(process.exitCode).toBeUndefined();
      const summary = JSON.parse(logs[logs.length - 1] ?? '{}') as {
        written: boolean;
        findings: unknown[];
      };
      expect(summary.written).toBe(true);
      expect(summary.findings).toEqual([]);
      expect(existsSync(out)).toBe(true);
      expect(existsSync(`${out}.va.json`)).toBe(true);

      await runCli(['validate', out, '--json']);
      expect(process.exitCode).toBeUndefined();
      const report = JSON.parse(logs[logs.length - 1] ?? '{}') as {
        valid: boolean;
        findings: unknown[];
      };
      expect(report.valid).toBe(true);
      expect(report.findings).toEqual([]);
    });

    it(`rebuilds ${typeId} byte-identically`, async () => {
      const out = join(dir, `${typeId}.html`);
      const before = readFileSync(out);
      await runCli([
        'build',
        join(dir, `${typeId}-source.json`),
        '--out',
        out,
        '--json',
      ]);
      expect(process.exitCode).toBeUndefined();
      expect(readFileSync(out)).toEqual(before);
    });
  }

  it('embeds one identical learning runtime across all four built types', () => {
    for (const { typeId } of LEARNING_TYPES) {
      const html = readFileSync(join(dir, `${typeId}.html`), 'utf-8');
      expect(html.includes(LEARNING_RUNTIME_JS)).toBe(true);
    }
  });

  it('carries the per-type learning mode inside each built document', () => {
    const expectedModes: Record<string, string> = {
      lesson: 'lesson',
      'interactive-book': 'book',
      'branching-scenario': 'scenario',
      quiz: 'quiz',
    };
    for (const { typeId } of LEARNING_TYPES) {
      const html = readFileSync(join(dir, `${typeId}.html`), 'utf-8');
      expect(html).toContain(`"mode":"${expectedModes[typeId]}"`);
    }
  });
});
