import type { ExecutorContext, TaskGraph } from '@nx/devkit';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanupTempDirs, createFixture } from '../src/testing';
import {
  tscBatchExecutor,
  tscExecutor,
  type TscOptions,
} from '../src/executors/tsc';

type BatchResult = { success: boolean; terminalOutput: string };

async function asRecord(
  results: Awaited<ReturnType<typeof tscBatchExecutor>>,
): Promise<Record<string, BatchResult>> {
  const record: Record<string, BatchResult> = {};
  for await (const { task, result } of results) {
    record[task] = result;
  }
  return record;
}

// Truy cập fail-loud: thiếu entry thì throw thay vì để expect đọc undefined
// (noUncheckedIndexedAccess).
function mustResult(
  results: Record<string, BatchResult>,
  taskId: string,
): BatchResult {
  const result = results[taskId];
  if (result === undefined) {
    throw new Error(`Missing batch result for ${taskId}`);
  }
  return result;
}

// Config composite tối thiểu để solution builder build được như mọi
// tsconfig.lib.json của workspace.
const LIB_CONFIG = JSON.stringify({
  compilerOptions: {
    composite: true,
    declaration: true,
    outDir: 'dist',
    rootDir: 'src',
    tsBuildInfoFile: 'dist/tsconfig.lib.tsbuildinfo',
  },
  include: ['src/**/*.ts'],
});

function executorContext(root: string): ExecutorContext {
  return { root } as unknown as ExecutorContext;
}

function batchTaskGraph(optionsById: Record<string, TscOptions>): TaskGraph {
  return {
    tasks: Object.fromEntries(
      Object.entries(optionsById).map(([id]) => [id, { id }]),
    ),
  } as unknown as TaskGraph;
}

afterEach(cleanupTempDirs);

describe('tscBatchExecutor', () => {
  it('runs one tsc -b pass and reports success per task', async () => {
    const dir = createFixture({
      'apps/a/tsconfig.lib.json': LIB_CONFIG,
      'apps/a/src/main.ts': 'export const a = 1;\n',
      'apps/b/tsconfig.lib.json': LIB_CONFIG,
      'apps/b/src/main.ts': 'export const b: number = "x";\n',
    });

    const options: Record<string, TscOptions> = {
      'apps/a:typecheck': { cwd: 'apps/a', tsConfig: 'tsconfig.lib.json' },
      'apps/b:typecheck': { cwd: 'apps/b', tsConfig: 'tsconfig.lib.json' },
    };

    const results = await asRecord(
      tscBatchExecutor(
        batchTaskGraph(options),
        options,
        {},
        executorContext(dir),
      ),
    );

    const taskA = mustResult(results, 'apps/a:typecheck');
    const taskB = mustResult(results, 'apps/b:typecheck');
    expect(taskA.success).toBe(true);
    expect(taskA.terminalOutput).toBe('');
    expect(taskB.success).toBe(false);
    expect(taskB.terminalOutput).toContain('TS2322');
    expect(taskB.terminalOutput).toContain('apps/b/src/main.ts');
  });

  it('emits declaration files and tsbuildinfo into dist', async () => {
    const dir = createFixture({
      'apps/a/tsconfig.lib.json': LIB_CONFIG,
      'apps/a/src/main.ts': 'export const a = 1;\n',
    });

    // Phải iterate: generator body chỉ chạy khi bị consume.
    await asRecord(
      tscBatchExecutor(
        batchTaskGraph({ a: { cwd: 'apps/a', tsConfig: 'tsconfig.lib.json' } }),
        { a: { cwd: 'apps/a', tsConfig: 'tsconfig.lib.json' } },
        {},
        executorContext(dir),
      ),
    );

    expect(existsSync(join(dir, 'apps/a/dist/main.d.ts'))).toBe(true);
    expect(existsSync(join(dir, 'apps/a/dist/tsconfig.lib.tsbuildinfo'))).toBe(
      true,
    );
  });

  it('succeeds quietly on a warm rebuild with tsbuildinfo present', async () => {
    const dir = createFixture({
      'apps/a/tsconfig.lib.json': LIB_CONFIG,
      'apps/a/src/main.ts': 'export const a = 1;\n',
    });
    const options = { a: { cwd: 'apps/a', tsConfig: 'tsconfig.lib.json' } };

    await asRecord(
      tscBatchExecutor(
        batchTaskGraph(options),
        options,
        {},
        executorContext(dir),
      ),
    );
    const results = await asRecord(
      tscBatchExecutor(
        batchTaskGraph(options),
        options,
        {},
        executorContext(dir),
      ),
    );

    const result = mustResult(results, 'a');
    expect(result.success).toBe(true);
    expect(result.terminalOutput).toBe('');
  });

  it('fails a task whose tsconfig matches no inputs', async () => {
    const dir = createFixture({
      'apps/a/tsconfig.lib.json': LIB_CONFIG,
    });
    const options = { a: { cwd: 'apps/a', tsConfig: 'tsconfig.lib.json' } };

    const results = await asRecord(
      tscBatchExecutor(
        batchTaskGraph(options),
        options,
        {},
        executorContext(dir),
      ),
    );

    const result = mustResult(results, 'a');
    expect(result.success).toBe(false);
    expect(result.terminalOutput).toContain('TS18003');
  });

  it('attributes file errors and config errors to different failing tasks', async () => {
    const dir = createFixture({
      'apps/b/tsconfig.lib.json': LIB_CONFIG,
      'apps/b/src/main.ts': 'export const b: number = "x";\n',
      'apps/c/tsconfig.lib.json': LIB_CONFIG,
    });
    const options: Record<string, TscOptions> = {
      b: { cwd: 'apps/b', tsConfig: 'tsconfig.lib.json' },
      c: { cwd: 'apps/c', tsConfig: 'tsconfig.lib.json' },
    };

    const results = await asRecord(
      tscBatchExecutor(
        batchTaskGraph(options),
        options,
        {},
        executorContext(dir),
      ),
    );

    const resultB = mustResult(results, 'b');
    const resultC = mustResult(results, 'c');
    expect(resultB.success).toBe(false);
    expect(resultB.terminalOutput).toContain('TS2322');
    expect(resultB.terminalOutput).not.toContain('TS18003');
    expect(resultC.success).toBe(false);
    expect(resultC.terminalOutput).toContain('TS18003');
  });

  it('returns an empty result set for an empty batch', async () => {
    const dir = createFixture({ 'apps/a/tsconfig.lib.json': LIB_CONFIG });

    const results = await asRecord(
      tscBatchExecutor(batchTaskGraph({}), {}, {}, executorContext(dir)),
    );

    expect(results).toEqual({});
  });
});

describe('tscExecutor', () => {
  it('type-checks a single project', async () => {
    const dir = createFixture({
      'apps/a/tsconfig.lib.json': LIB_CONFIG,
      'apps/a/src/main.ts': 'export const a = 1;\n',
    });

    const result = await tscExecutor(
      { cwd: 'apps/a', tsConfig: 'tsconfig.lib.json' },
      executorContext(dir),
    );

    expect(result.success).toBe(true);
  });

  it('reports failure for a single project with errors', async () => {
    const dir = createFixture({
      'apps/a/tsconfig.lib.json': LIB_CONFIG,
      'apps/a/src/main.ts': 'export const b: number = "x";\n',
    });

    const result = await tscExecutor(
      { cwd: 'apps/a', tsConfig: 'tsconfig.lib.json' },
      executorContext(dir),
    );

    expect(result.success).toBe(false);
  });
});
