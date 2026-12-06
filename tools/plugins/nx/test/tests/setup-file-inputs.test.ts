import type { ResolvedConfig } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';
import { createTempFixture } from '@workspace/test-utils';
import {
  collectSetupFileInputs,
  isDeclarableWsPath,
  resolveSetupFileCandidates,
  type VitestTestOptions,
} from '../utils/setup-file-inputs';

const fixtures: { cleanup(): void }[] = [];

function createFixture(files: Record<string, string>): string {
  const fixture = createTempFixture({ files, prefix: 'nx-plugin-test-' });
  fixtures.push(fixture);
  return fixture.dir;
}

afterEach(() => {
  for (const fixture of fixtures.splice(0)) {
    fixture.cleanup();
  }
});

function viteConfigWith(test: VitestTestOptions): ResolvedConfig {
  return { test } as unknown as ResolvedConfig;
}

describe('resolveSetupFileCandidates', () => {
  it('returns nothing for the workspace-root project', () => {
    expect(
      resolveSetupFileCandidates(
        viteConfigWith({ setupFiles: './setup.ts' }),
        '.',
        '/ws',
        '.',
      ),
    ).toEqual([]);
  });

  it('resolves relative entries against the project root', () => {
    expect(
      resolveSetupFileCandidates(
        viteConfigWith({ setupFiles: '../../tools/setup.ts' }),
        'apps/a',
        '/ws',
        'apps/a',
      ),
    ).toEqual(['tools/setup.ts']);
  });

  it('merges string and array forms of both options', () => {
    expect(
      resolveSetupFileCandidates(
        viteConfigWith({
          setupFiles: ['../../tools/first.ts', '../../tools/second.ts'],
          globalSetup: '../../tools/global.ts',
        }),
        'apps/a',
        '/ws',
        'apps/a',
      ),
    ).toEqual(['tools/first.ts', 'tools/second.ts', 'tools/global.ts']);
  });

  it('resolves entries against the authored vite root when set', () => {
    expect(
      resolveSetupFileCandidates(
        viteConfigWith({ setupFiles: './setup.ts' }),
        'apps/a',
        '/ws',
        'apps/a',
        '../../tools',
      ),
    ).toEqual(['tools/setup.ts']);
  });

  it('drops entries inside the project, node_modules, or outside the workspace', () => {
    expect(
      resolveSetupFileCandidates(
        viteConfigWith({
          setupFiles: [
            './setup.ts',
            '../node_modules/pkg/setup.ts',
            '../../../beyond/setup.ts',
          ],
        }),
        'apps/a',
        '/ws',
        'apps/a',
      ),
    ).toEqual([]);
  });
});

describe('collectSetupFileInputs', () => {
  it('declares existing candidates with their tsconfig extends chain', () => {
    const dir = createFixture({
      'tsconfig.shared.json': JSON.stringify({ compilerOptions: {} }),
      'tools/tsconfig.json': JSON.stringify({
        extends: '../tsconfig.shared.json',
      }),
      'tools/setup.ts': '',
      'apps/a/project.json': '{}',
      'apps/a/src/main.ts': '',
    });

    const { files, tsconfigs } = collectSetupFileInputs(
      ['tools/setup.ts'],
      'apps/a',
      dir,
      new Map(),
    );

    expect(files).toEqual(['tools/setup.ts']);
    expect(tsconfigs).toContain('tools/tsconfig.json');
    expect(tsconfigs).toContain('tsconfig.shared.json');
  });

  it('skips candidates that do not exist', () => {
    const dir = createFixture({ 'apps/a/project.json': '{}' });

    const { files, tsconfigs } = collectSetupFileInputs(
      ['tools/missing.ts'],
      'apps/a',
      dir,
      new Map(),
    );

    expect(files).toEqual([]);
    expect(tsconfigs).toEqual([]);
  });
});

describe('isDeclarableWsPath', () => {
  it('accepts paths outside the project root', () => {
    expect(isDeclarableWsPath('tools/setup.ts', 'apps/a')).toBe(true);
  });

  it('rejects paths outside the workspace, in node_modules, or inside the project', () => {
    expect(isDeclarableWsPath('../beyond/setup.ts', 'apps/a')).toBe(false);
    expect(isDeclarableWsPath('node_modules/pkg/setup.ts', 'apps/a')).toBe(
      false,
    );
    expect(
      isDeclarableWsPath('apps/a/node_modules/pkg/setup.ts', 'apps/a'),
    ).toBe(false);
    expect(isDeclarableWsPath('apps/a/setup.ts', 'apps/a')).toBe(false);
    expect(isDeclarableWsPath('apps/a', 'apps/a')).toBe(false);
  });
});
