import { readJson, type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { describe, expect, it } from 'vitest';

import eslintPluginGenerator from './generator';

describe('eslintPluginGenerator', () => {
  it('scaffolds an eslint-plugin project and registers its tsconfig path', async () => {
    const tree: Tree = createTreeWithEmptyWorkspace({ formatter: 'none' });
    tree.write(
      'tsconfig.base.json',
      JSON.stringify({ compilerOptions: { paths: {} } }),
    );

    await eslintPluginGenerator(tree, {
      name: 'example',
      description: 'Example plugin',
    });

    const project = readJson<{ name: string; tags: string[] }>(
      tree,
      'tools/plugins/eslint/example/project.json',
    );
    expect(project.name).toBe('eslint-plugin-example');
    expect(project.tags).toEqual(['kind:tooling']);
    expect(tree.exists('tools/plugins/eslint/example/index.ts')).toBe(true);
    expect(tree.exists('tools/plugins/eslint/example/src/plugin.ts')).toBe(
      true,
    );

    const base = readJson<{
      compilerOptions: { paths: Record<string, string[]> };
    }>(tree, 'tsconfig.base.json');
    expect(base.compilerOptions.paths['eslint-plugin-example']).toEqual([
      './tools/plugins/eslint/example/index.ts',
    ]);

    const vitest =
      tree.read('tools/plugins/eslint/example/vitest.config.mts', 'utf-8') ??
      '';
    expect(vitest).toContain("name: 'eslint-plugin-example'");
    expect(vitest).toContain("environment: 'node'");
    expect(vitest).toContain(
      "cacheDir: '../../../../.cache/vite/tools/plugins/eslint/example'",
    );
    expect(vitest).toContain("fsModuleCachePath: '../../../../.cache/vitest'");

    const plugin =
      tree.read('tools/plugins/eslint/example/src/plugin.ts', 'utf-8') ?? '';
    expect(plugin).toContain("name: 'eslint-plugin-example'");
    expect(plugin).toContain("plugins: { 'example': plugin }");
  });
});
