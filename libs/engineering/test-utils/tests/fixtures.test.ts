import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createGitRepo, createTempFixture } from '../src/fixtures.ts';

const fixtures: { cleanup(): void }[] = [];

function tracked<T extends { cleanup(): void }>(fixture: T): T {
  fixtures.push(fixture);
  return fixture;
}

afterEach(() => {
  for (const fixture of fixtures.splice(0)) {
    fixture.cleanup();
  }
});

describe('createTempFixture', () => {
  it('writes flat and nested files and reports the created dir', () => {
    const { dir } = tracked(
      createTempFixture({
        files: {
          'root.txt': 'flat',
          'apps/api/src/main.ts': 'nested',
        },
      }),
    );

    expect(dir).toContain('test-utils-');
    expect(existsSync(dir)).toBe(true);
    expect(existsSync(join(dir, 'root.txt'))).toBe(true);
    expect(existsSync(join(dir, 'apps/api/src/main.ts'))).toBe(true);
  });

  it('writes Buffer content byte for byte', () => {
    const payload = Buffer.from([0, 255, 128]);
    const { dir } = tracked(
      createTempFixture({ files: { 'blob.bin': payload } }),
    );

    expect(readFileSync(join(dir, 'blob.bin'))).toEqual(payload);
  });

  it('honors baseDir and prefix when given', () => {
    const base = tracked(createTempFixture({ files: {} })).dir;
    const { dir } = tracked(
      createTempFixture({ prefix: 'custom-', baseDir: base, files: {} }),
    );

    expect(dir.startsWith(join(base, 'custom-'))).toBe(true);
  });

  it('removes the whole tree on cleanup', () => {
    const fixture = createTempFixture({ files: { 'a/b.txt': 'x' } });
    fixture.cleanup();

    expect(existsSync(fixture.dir)).toBe(false);
    expect(() => fixture.cleanup()).not.toThrow();
  });
});

describe('createGitRepo', () => {
  it('initializes a real repository on branch main', () => {
    const repo = tracked(createGitRepo({ files: {} }));

    expect(repo.git(['rev-parse', '--is-inside-work-tree']).trim()).toBe(
      'true',
    );
    // HEAD chưa sinh khi repo trống commit: hỏi symbolic-ref thay vì rev-parse.
    expect(repo.git(['symbolic-ref', '--short', 'HEAD']).trim()).toBe('main');
  });

  it('tracks declared files when initialCommit is set', () => {
    const repo = tracked(
      createGitRepo({
        files: { 'config.json': '{}\n' },
        initialCommit: true,
      }),
    );

    expect(repo.git(['ls-files']).trim()).toBe('config.json');
    expect(repo.git(['rev-parse', 'HEAD']).trim()).toMatch(/^[0-9a-f]{40}$/);
  });

  it('initializes a sha-256 repository when objectFormat is set', () => {
    const repo = tracked(createGitRepo({ files: {}, objectFormat: 'sha256' }));

    expect(repo.git(['config', 'extensions.objectformat']).trim()).toBe(
      'sha256',
    );
    repo.git(['commit', '--allow-empty', '-q', '-m', 'chore: sha256']);
    expect(repo.git(['rev-parse', 'HEAD']).trim()).toMatch(/^[0-9a-f]{64}$/);
  });

  it('leaves an empty repository without a commit by default', () => {
    const repo = tracked(createGitRepo({ files: {} }));

    expect(() => repo.git(['rev-parse', 'HEAD'])).toThrow(
      /ambiguous argument 'HEAD'/,
    );
  });

  it('returns stdout utf8 and throws naming stderr on failure', () => {
    const repo = tracked(createGitRepo({ files: {} }));

    expect(repo.git(['config', 'user.name']).trim()).toBe('test-utils');
    expect(() => repo.git(['show', 'no-such-ref'])).toThrow(
      /no-such-ref|unknown revision/i,
    );
  });

  it('keeps git hermetic when GIT_DIR points somewhere else', () => {
    const repo = tracked(createGitRepo({ files: {} }));
    const previous = process.env.GIT_DIR;
    process.env.GIT_DIR = join(repo.dir, 'not-a-git-dir');

    try {
      // GIT_DIR sai đường dẫn sẽ làm git fail ngay nếu env không được scrub.
      expect(repo.git(['rev-parse', '--show-toplevel']).trim()).toBe(repo.dir);
    } finally {
      if (previous === undefined) {
        delete process.env.GIT_DIR;
      } else {
        process.env.GIT_DIR = previous;
      }
    }
  });
});
