import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTempFixture } from '@ecoma-io/test-utils';

import { runLint } from './lint.ts';

let root: string;
let cleanup: () => void;

beforeEach(() => {
  const fixture = createTempFixture({ prefix: 'agent-hooks-lint-', files: {} });
  root = fixture.dir;
  cleanup = () => {
    fixture.cleanup();
  };
});

afterEach(() => {
  cleanup();
});

function file(name: string): string {
  const absolute = join(root, name);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, 'x');
  return absolute;
}

interface FakeResponse {
  status: number | null;
  stdout: string;
  stderr: string;
}

/**
 * @returns Object chứa record `calls` (argv + cwd + env mỗi lần spawn) và
 * `runToolFn` dùng để thay runner thật.
 */
function fakeRunner(response: FakeResponse) {
  const calls: { argv: string[]; cwd: string; env: NodeJS.ProcessEnv }[] = [];
  return {
    calls,
    runToolFn: (
      argv: string[],
      options: { cwd: string; env: NodeJS.ProcessEnv },
    ) => {
      calls.push({ argv, cwd: options.cwd, env: options.env });
      return { ...response };
    },
  };
}

/**
 * JSON kết quả mà `devtools lint --result json` in ra stdout.
 * @returns Chuỗi JSON mô phỏng stdout của devtools.
 */
function resultJson(
  runs: Array<{
    tool: string;
    class?: string;
    status: string;
    exit?: number;
    output?: string;
  }>,
): string {
  return `${JSON.stringify({
    runs: runs.map((run) => ({ class: 'code-text', ...run })),
  })}\n`;
}

describe('runLint', () => {
  it('delegates to devtools lint --fix once and maps ok runs to exit 0', () => {
    const ts = file('a.ts');
    const fake = fakeRunner({
      status: 0,
      stdout: resultJson([
        { tool: 'prettier', status: 'ok' },
        { tool: 'eslint', status: 'ok' },
      ]),
      stderr: '',
    });

    const result = runLint(
      { tool_input: { file_path: 'a.ts' } },
      { root, ...fake },
    );

    expect(result).toEqual({ exitCode: 0 });
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]?.argv).toEqual([
      'go',
      'run',
      './tools/cli/devtools',
      'lint',
      '--fix',
      '--root',
      root,
      '--result',
      'json',
      ts,
    ]);
    expect(fake.calls[0]?.cwd).toBe(root);
  });

  it('passes every payload file through to one devtools run', () => {
    const ts = file('a.ts');
    const go = file('pkg/b.go');
    const fake = fakeRunner({ status: 0, stdout: resultJson([]), stderr: '' });

    runLint({ tool_input: { files: ['a.ts', 'pkg/b.go'] } }, { root, ...fake });

    expect(fake.calls[0]?.argv.slice(9)).toEqual([ts, go]);
  });

  it('skips devtools when the payload has no in-root files', () => {
    file('notes.txt');
    const fake = fakeRunner({ status: 0, stdout: '', stderr: '' });

    expect(runLint({}, { root, ...fake })).toEqual({ exitCode: 0 });
    expect(
      runLint({ tool_input: { file_path: '/etc/passwd' } }, { root, ...fake }),
    ).toEqual({ exitCode: 0 });
    // extractHookFiles chỉ giữ file tồn tại trên đĩa
    expect(
      runLint({ tool_input: { file_path: 'ghost.ts' } }, { root, ...fake }),
    ).toEqual({ exitCode: 0 });
    expect(fake.calls).toHaveLength(0);
  });

  it('blocks with exit 2 when a run reports files-failed', () => {
    file('a.ts');
    const fake = fakeRunner({
      status: 1,
      stdout: resultJson([
        { tool: 'prettier', status: 'ok' },
        {
          tool: 'eslint',
          status: 'files-failed',
          exit: 1,
          output: 'a.ts:1:1 error',
        },
      ]),
      stderr: '',
    });
    const report = vi.fn<(message: string) => void>();

    const result = runLint(
      { tool_input: { file_path: 'a.ts' } },
      { root, ...fake, report },
    );

    expect(result).toEqual({ exitCode: 2 });
    expect(report).toHaveBeenCalledWith(
      expect.stringContaining('eslint (code-text) files-failed'),
    );
    expect(report).toHaveBeenCalledWith(
      expect.stringContaining('a.ts:1:1 error'),
    );
  });

  it('blocks for bare sql files surfaced as files-failed', () => {
    file('db/migration.sql');
    const fake = fakeRunner({
      status: 1,
      stdout: resultJson([
        {
          tool: 'devtools',
          class: 'sql',
          status: 'files-failed',
          exit: 0,
          output: 'db/migration.sql',
        },
      ]),
      stderr: '',
    });
    const report = vi.fn<(message: string) => void>();

    const result = runLint(
      { tool_input: { file_path: 'db/migration.sql' } },
      { root, ...fake, report },
    );

    expect(result).toEqual({ exitCode: 2 });
    expect(report).toHaveBeenCalledWith(
      expect.stringContaining('db/migration.sql'),
    );
  });

  it('reports formatter-failed and tool-error runs without blocking', () => {
    file('a.ts');
    const fake = fakeRunner({
      status: 0,
      stdout: resultJson([
        {
          tool: 'prettier',
          status: 'formatter-failed',
          exit: 2,
          output: 'parse error',
        },
        { tool: 'eslint', status: 'tool-error', exit: 2, output: 'crash' },
      ]),
      stderr: '',
    });
    const report = vi.fn<(message: string) => void>();

    const result = runLint(
      { tool_input: { file_path: 'a.ts' } },
      { root, ...fake, report },
    );

    expect(result).toEqual({ exitCode: 0 });
    expect(report).toHaveBeenCalledTimes(2);
    expect(report).toHaveBeenCalledWith(
      expect.stringContaining('formatter-failed'),
    );
    expect(report).toHaveBeenCalledWith(expect.stringContaining('tool-error'));
  });

  it('reports and fails open when devtools output is not JSON', () => {
    file('a.ts');
    const fake = fakeRunner({
      status: 2,
      stdout: '',
      stderr: 'devtools: open lint-format.json: no such file\n',
    });
    const report = vi.fn<(message: string) => void>();

    const result = runLint(
      { tool_input: { file_path: 'a.ts' } },
      { root, ...fake, report },
    );

    // devtools hỏng là tool error: report nhưng không chặn agent
    expect(result).toEqual({ exitCode: 0 });
    expect(report).toHaveBeenCalledWith(
      expect.stringContaining('lint pipeline failed'),
    );
    expect(report).toHaveBeenCalledWith(
      expect.stringContaining('no such file'),
    );
  });

  it('reports and fails open when the devtools process cannot spawn', () => {
    file('a.ts');
    const fake = fakeRunner({ status: null, stdout: '', stderr: '' });
    const report = vi.fn<(message: string) => void>();

    const result = runLint(
      { tool_input: { file_path: 'a.ts' } },
      { root, ...fake, report },
    );

    expect(result).toEqual({ exitCode: 0 });
    expect(report).toHaveBeenCalledWith(
      expect.stringContaining('lint pipeline failed'),
    );
  });

  it('forwards the injected env to the devtools process', () => {
    file('a.ts');
    const fake = fakeRunner({ status: 0, stdout: resultJson([]), stderr: '' });
    const env = { PATH: '/custom' };

    runLint({ tool_input: { file_path: 'a.ts' } }, { root, env, ...fake });

    expect(fake.calls[0]?.env).toBe(env);
  });

  it('reports run output through stderr by default', () => {
    file('a.ts');
    const fake = fakeRunner({
      status: 1,
      stdout: resultJson([
        { tool: 'eslint', status: 'files-failed', exit: 1, output: 'boom' },
      ]),
      stderr: '',
    });
    const stderrWrite = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

    try {
      const result = runLint(
        { tool_input: { file_path: 'a.ts' } },
        { root, ...fake },
      );
      expect(result).toEqual({ exitCode: 2 });
      // mockRestore reset cả call history nên assert phải trước restore
      expect(stderrWrite).toHaveBeenCalledWith(expect.stringContaining('boom'));
    } finally {
      stderrWrite.mockRestore();
    }
  });
});
