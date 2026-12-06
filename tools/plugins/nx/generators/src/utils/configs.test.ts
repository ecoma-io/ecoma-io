import { readJson, type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { describe, expect, it } from 'vitest';

import { writeProjectConfigs } from './configs';

describe('writeProjectConfigs', () => {
  it('computes workspace-relative paths from the project depth', () => {
    const tree: Tree = createTreeWithEmptyWorkspace({ formatter: 'none' });
    tree.write(
      'tsconfig.base.json',
      JSON.stringify({ compilerOptions: { paths: {} } }),
    );

    writeProjectConfigs(tree, 'pkgs/depth-two', {
      projectName: 'depth-two',
      description: 'Depth-two project',
      tags: ['kind:tooling'],
      vitestName: 'depth-two',
      environment: 'node',
      libInclude: ['src/**/*.ts'],
      libExclude: ['src/**/*.test.ts'],
    });

    const vitest = tree.read('pkgs/depth-two/vitest.config.mts', 'utf-8') ?? '';
    expect(vitest).toContain("cacheDir: '../../.cache/vite/pkgs/depth-two'");
    expect(vitest).toContain("fsModuleCachePath: '../../.cache/vitest'");
    expect(vitest).toContain('fsModuleCache: true');

    const project = readJson<{ $schema: string }>(
      tree,
      'pkgs/depth-two/project.json',
    );
    expect(project.$schema).toBe(
      '../../node_modules/nx/schemas/project-schema.json',
    );

    const tsconfigLib = readJson<{ extends: string }>(
      tree,
      'pkgs/depth-two/tsconfig.lib.json',
    );
    expect(tsconfigLib.extends).toBe('../../tsconfig.base.json');
  });
});
