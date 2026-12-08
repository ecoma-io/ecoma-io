import { readJson, type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { describe, expect, it } from 'vitest';

import cliGenerator from './generator';

describe('cliGenerator', () => {
  it('scaffolds a citty CLI project without a tsconfig path entry', async () => {
    const tree: Tree = createTreeWithEmptyWorkspace({ formatter: 'none' });
    tree.write(
      'tsconfig.base.json',
      JSON.stringify({ compilerOptions: { paths: {} } }),
    );

    await cliGenerator(tree, {
      name: 'example',
      description: 'Example CLI',
    });

    const project = readJson<{ name: string; tags: string[] }>(
      tree,
      'tools/cli/example/project.json',
    );
    expect(project.name).toBe('example-cli');
    expect(project.tags).toEqual(['kind:tooling']);
    expect(tree.exists('tools/cli/example/src/index.ts')).toBe(true);

    // Entry gốc bin: runMain wrap app của src/index.ts (kiểu tools/cli/code-review).
    const bin = tree.read('tools/cli/example/index.ts', 'utf-8') ?? '';
    expect(bin).toContain("import { runMain } from 'citty'");
    expect(bin).toContain("from './src/index.ts'");
    expect(bin).toContain('void runMain(app);');

    const base = readJson<{
      compilerOptions: { paths: Record<string, string[]> };
    }>(tree, 'tsconfig.base.json');
    expect(Object.keys(base.compilerOptions.paths)).toEqual([]);

    const entry = tree.read('tools/cli/example/src/index.ts', 'utf-8') ?? '';
    expect(entry).toContain("name: 'example'");
    expect(entry).toContain("description: 'Example CLI'");
    expect(entry).toContain("throw new Error('Not implemented.')");

    const vitest =
      tree.read('tools/cli/example/vitest.config.mts', 'utf-8') ?? '';
    expect(vitest).toContain("name: '@workspace/example'");
    expect(vitest).toContain("environment: 'node'");
    expect(vitest).not.toContain('plugins');
  });
});
