import type { CreateNodesResultArray } from '@nx/devkit';
import { afterEach, describe, expect, it } from 'vitest';

// Chạy qua entry công khai để test đúng bề mặt Nx tiêu thụ (index.ts chỉ re-export).
import { createNodes } from '../index';
import {
  cleanupTempDirs,
  contextFor,
  createFixture,
  type LintTarget,
} from '../src/testing';

function runCreateNodes(
  workspaceRoot: string,
  configFiles: string[],
): Record<string, { targets?: { lint?: LintTarget } }> {
  // Callback này luôn trả CreateNodesResultArray (một fragment duy nhất),
  // cast để hợp lệ hoá bề mặt trước khi test parse.
  const results = createNodes[1](
    configFiles,
    {},
    contextFor(workspaceRoot),
  ) as CreateNodesResultArray;
  return Object.fromEntries(
    results.flatMap(([, value]) => Object.entries(value.projects ?? {})),
  );
}

afterEach(cleanupTempDirs);

describe('createNodes dispatch', () => {
  it('registers a lint target for every project declared via project.json', () => {
    const dir = createFixture({
      'project.json': JSON.stringify({ name: 'root' }),
      'apps/demo/project.json': JSON.stringify({ name: 'demo' }),
      'tools/cli/devtools/project.json': JSON.stringify({ name: 'devtools' }),
    });

    const projects = runCreateNodes(dir, [
      'project.json',
      'apps/demo/project.json',
      'tools/cli/devtools/project.json',
    ]);

    expect(Object.keys(projects)).toEqual([
      '.',
      'apps/demo',
      'tools/cli/devtools',
    ]);
    for (const [root, project] of Object.entries(projects)) {
      const lint = project.targets?.lint;
      expect(lint?.command, root).toContain(
        `--project '${root === '.' ? '.' : root}'`,
      );
      expect(lint?.options?.cwd, root).toBe(root);
      expect(lint?.cache, root).toBe(true);
    }
  });

  it('hashes the manifest and tool config globs from the fixture manifest', () => {
    const dir = createFixture({
      'apps/demo/project.json': '{}',
    });

    const lint = runCreateNodes(dir, ['apps/demo/project.json'])['apps/demo']
      ?.targets?.lint;

    expect(lint?.inputs).toEqual([
      'default',
      '{workspaceRoot}/lint-format.json',
      '{workspaceRoot}/pnpm-lock.yaml',
      '{workspaceRoot}/toolchain.yaml',
      '{workspaceRoot}/go.work',
      '{workspaceRoot}/go.work.sum',
      '{workspaceRoot}/tools/cli/devtools/**',
      '{workspaceRoot}/.sqlfluff',
      '{workspaceRoot}/eslint.config.*',
    ]);
  });

  it('does not register a target for a root with only a package.json', () => {
    const dir = createFixture({
      'libs/node/package.json': JSON.stringify({ name: 'node' }),
    });

    const projects = runCreateNodes(dir, ['libs/node/package.json']);

    expect(projects).toEqual({});
  });

  it('registers one target when project.json and package.json share a root', () => {
    const dir = createFixture({
      'apps/demo/project.json': '{}',
      'apps/demo/package.json': JSON.stringify({ name: 'demo' }),
    });

    const projects = runCreateNodes(dir, [
      'apps/demo/project.json',
      'apps/demo/package.json',
    ]);

    expect(Object.keys(projects)).toEqual(['apps/demo']);
  });

  it('returns the same projects on a second run', () => {
    const dir = createFixture({
      'apps/demo/project.json': '{}',
    });
    const files = ['apps/demo/project.json'];

    expect(runCreateNodes(dir, files)).toEqual(runCreateNodes(dir, files));
  });
});
