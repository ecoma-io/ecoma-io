import { readJson, type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { describe, expect, it } from 'vitest';

import uiComponentGenerator from './generator';

describe('uiComponentGenerator', () => {
  it('scaffolds a ui primitive with vue configs and a tsconfig path entry', async () => {
    const tree: Tree = createTreeWithEmptyWorkspace({ formatter: 'none' });
    tree.write(
      'tsconfig.base.json',
      JSON.stringify({ compilerOptions: { paths: {} } }),
    );
    tree.write(
      'tools/workbenches/storybook/project.json',
      JSON.stringify({
        name: 'storybook',
        implicitDependencies: ['ui-button'],
      }),
    );

    await uiComponentGenerator(tree, {
      name: 'icon-button',
      description: 'Icon button primitive',
    });

    const project = readJson<{ name: string; tags: string[] }>(
      tree,
      'libs/ui/primitives/icon-button/project.json',
    );
    expect(project.name).toBe('ui-icon-button');
    expect(project.tags).toEqual(['kind:ui']);

    expect(
      tree.exists('libs/ui/primitives/icon-button/src/lib/icon-button.vue'),
    ).toBe(true);
    expect(
      tree.exists('libs/ui/primitives/icon-button/src/lib/icon-button.test.ts'),
    ).toBe(true);
    expect(
      tree.exists(
        'libs/ui/primitives/icon-button/src/lib/icon-button.stories.ts',
      ),
    ).toBe(true);
    expect(
      tree.exists(
        'libs/ui/primitives/icon-button/src/lib/icon-button.variants.ts',
      ),
    ).toBe(true);
    expect(
      tree.exists('libs/ui/primitives/icon-button/tests/index.test.ts'),
    ).toBe(true);
    expect(tree.exists('libs/ui/primitives/icon-button/src/sfc.d.ts')).toBe(
      true,
    );

    const barrelTest =
      tree.read(
        'libs/ui/primitives/icon-button/tests/index.test.ts',
        'utf-8',
      ) ?? '';
    expect(barrelTest).toContain("from '../src/index'");
    expect(barrelTest).toContain("from '../src/lib'");

    const libIndex =
      tree.read('libs/ui/primitives/icon-button/src/lib/index.ts', 'utf-8') ??
      '';
    expect(libIndex).toContain('export { default as IconButton }');
    expect(libIndex).toContain('export { IconButtonVariants }');

    const base = readJson<{
      compilerOptions: { paths: Record<string, string[]> };
    }>(tree, 'tsconfig.base.json');
    expect(base.compilerOptions.paths['@workspace/ui-icon-button']).toEqual([
      './libs/ui/primitives/icon-button/src/index.ts',
    ]);

    const tsconfigLib = readJson<{
      compilerOptions: { lib?: string[] };
      references: { path: string }[];
    }>(tree, 'libs/ui/primitives/icon-button/tsconfig.lib.json');
    expect(tsconfigLib.compilerOptions.lib).toEqual([
      'es2023',
      'DOM',
      'DOM.Iterable',
    ]);
    expect(tsconfigLib.references).toEqual([
      { path: '../../../foundation/ui-foundation/tsconfig.lib.json' },
    ]);

    const vitest =
      tree.read('libs/ui/primitives/icon-button/vitest.config.mts', 'utf-8') ??
      '';
    expect(vitest).toContain("name: '@workspace/ui-icon-button'");
    // Cross-import package anh em (pattern ui-field) cần resolve qua
    // tsconfig paths, vì Vite 8 mặc định tắt.
    expect(vitest).toContain('tsconfigPaths: true');
    expect(vitest).toContain("environment: 'happy-dom'");
    expect(vitest).toContain("pool: 'vmThreads'");
    expect(vitest).toContain('plugins: [vue()]');
    expect(vitest).toContain(
      "'{src,tests,utils}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'",
    );

    const stories =
      tree.read(
        'libs/ui/primitives/icon-button/src/lib/icon-button.stories.ts',
        'utf-8',
      ) ?? '';
    expect(stories).toContain("@workspace/ui-icon-button'");

    // Storybook thu stories bằng glob nên cần cạnh implicit tường minh.
    const storybook = readJson<{ implicitDependencies: string[] }>(
      tree,
      'tools/workbenches/storybook/project.json',
    );
    expect(storybook.implicitDependencies).toEqual([
      'ui-button',
      'ui-icon-button',
    ]);
  });

  it('appends the storybook dependency without duplicating an existing entry', async () => {
    const tree: Tree = createTreeWithEmptyWorkspace({ formatter: 'none' });
    tree.write(
      'tsconfig.base.json',
      JSON.stringify({ compilerOptions: { paths: {} } }),
    );
    tree.write(
      'tools/workbenches/storybook/project.json',
      JSON.stringify({ name: 'storybook', implicitDependencies: ['ui-icon'] }),
    );

    await uiComponentGenerator(tree, {
      name: 'icon',
      description: 'Icon primitive',
    });
    await uiComponentGenerator(tree, {
      name: 'icon',
      description: 'Icon primitive',
    });

    const storybook = readJson<{ implicitDependencies: string[] }>(
      tree,
      'tools/workbenches/storybook/project.json',
    );
    expect(storybook.implicitDependencies).toEqual(['ui-icon']);
  });
});
