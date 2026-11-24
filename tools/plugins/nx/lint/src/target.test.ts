import { describe, expect, it } from 'vitest';

import { buildLintTarget } from './target';

describe('buildLintTarget', () => {
  it('builds a cacheable devtools check command scoped to the project', () => {
    const target = buildLintTarget('/ws', 'apps/demo', ['eslint.config.*']);

    expect(target.command).toBe(
      `go run '/ws/tools/cli/devtools' lint --check --project 'apps/demo' --root '/ws'`,
    );
    expect(target.cache).toBe(true);
    expect(target.options).toEqual({ cwd: 'apps/demo' });
  });

  it('hashes the manifest, tool behavior sources and every tool config glob into inputs', () => {
    const target = buildLintTarget('/ws', 'apps/demo', [
      'eslint.config.*',
      '.sqlfluff',
    ]);

    expect(target.inputs).toEqual([
      'default',
      '{workspaceRoot}/lint-format.json',
      '{workspaceRoot}/pnpm-lock.yaml',
      '{workspaceRoot}/toolchain.yaml',
      '{workspaceRoot}/go.work',
      '{workspaceRoot}/go.work.sum',
      '{workspaceRoot}/tools/cli/devtools/**',
      '{workspaceRoot}/eslint.config.*',
      '{workspaceRoot}/.sqlfluff',
    ]);
  });

  it('declares no outputs because check mode is read-only', () => {
    const target = buildLintTarget('/ws', 'apps/demo', []);

    expect(target.outputs).toBeUndefined();
  });

  it('targets the root project the same way for unclaimed files', () => {
    const target = buildLintTarget('/ws', '.', []);

    expect(target.command).toContain(`--project '.'`);
    expect(target.options).toEqual({ cwd: '.' });
  });

  it('quotes workspace paths containing single quotes for the shell', () => {
    const target = buildLintTarget("/ws'o", 'apps/demo', []);

    expect(target.command).toContain(`go run '/ws'\\''o/tools/cli/devtools'`);
  });
});
