import { afterEach, describe, expect, it } from 'vitest';

import { createTempFixture } from '@workspace/test-utils';

import { hasMainPackage } from '../src/graph/create-nodes/has-main-package';

const fixtures: { cleanup(): void }[] = [];

function createFixture(files: Record<string, string>): string {
  const fixture = createTempFixture({ files, prefix: 'nx-plugin-golang-' });
  fixtures.push(fixture);
  return fixture.dir;
}

afterEach(() => {
  for (const fixture of fixtures.splice(0)) {
    fixture.cleanup();
  }
});

describe('hasMainPackage', () => {
  it('returns false when the project path does not exist', () => {
    expect(hasMainPackage('/does-not-exist', 'apps/api', 'api')).toBe(false);
  });

  it('returns false when no common main file exists', () => {
    const root = createFixture({ 'libs/utils/utils.go': 'package utils\n' });
    expect(hasMainPackage(root, 'libs/utils', 'utils')).toBe(false);
  });

  it('returns false when a main file exists but declares another package', () => {
    const root = createFixture({ 'libs/utils/main.go': 'package utils\n' });
    expect(hasMainPackage(root, 'libs/utils', 'utils')).toBe(false);
  });

  it.each(['cmd.go', 'app.go', 'server.go'])(
    'returns true when %s declares package main',
    (file) => {
      const root = createFixture({
        [`libs/utils/${file}`]: 'package main\n',
      });
      expect(hasMainPackage(root, 'libs/utils', 'utils')).toBe(true);
    },
  );

  it('returns true when {projectName}.go declares package main', () => {
    const root = createFixture({ 'libs/utils/utils.go': 'package main\n' });
    expect(hasMainPackage(root, 'libs/utils', 'utils')).toBe(true);
  });
});
