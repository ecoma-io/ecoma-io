import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createTempFixture } from '@workspace/test-utils';
import { getProjects } from '../src/library/get-projects';

const workspaceRoot = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  '..',
  '..',
);

describe('getProjects', () => {
  it('collects project names from nested project.json manifests', () => {
    const fixture = createTempFixture({
      prefix: 'nx-scopes-collect-',
      files: {
        'project.json': JSON.stringify({ name: 'root' }),
        'apps/home/project.json': JSON.stringify({ name: 'home' }),
        'libs/deep/nested/project.json': JSON.stringify({
          name: 'deep-nested',
        }),
      },
    });
    try {
      expect(getProjects(fixture.dir)).toEqual(['deep-nested', 'home', 'root']);
    } finally {
      fixture.cleanup();
    }
  });

  it('does not descend into a project directory that has its own manifest', () => {
    const fixture = createTempFixture({
      prefix: 'nx-scopes-nested-',
      files: {
        'apps/outer/project.json': JSON.stringify({ name: 'outer' }),
        'apps/outer/vendor/project.json': JSON.stringify({ name: 'phantom' }),
      },
    });
    try {
      expect(getProjects(fixture.dir)).toEqual(['outer']);
    } finally {
      fixture.cleanup();
    }
  });

  it('skips git and nx cache directories plus build output directories', () => {
    const fixture = createTempFixture({
      prefix: 'nx-scopes-ignored-',
      files: {
        '.git/project.json': JSON.stringify({ name: 'git' }),
        '.nx/project.json': JSON.stringify({ name: 'nx-cache' }),
        'node_modules/pkg/project.json': JSON.stringify({ name: 'vendored' }),
        'dist/project.json': JSON.stringify({ name: 'dist' }),
        'out-tsc/project.json': JSON.stringify({ name: 'out-tsc' }),
        'coverage/project.json': JSON.stringify({ name: 'coverage' }),
      },
    });
    try {
      expect(getProjects(fixture.dir)).toEqual([]);
    } finally {
      fixture.cleanup();
    }
  });

  it('collects projects declared inside dot-directories', () => {
    const fixture = createTempFixture({
      prefix: 'nx-scopes-dotdir-',
      files: {
        '.github/project.json': JSON.stringify({ name: 'github' }),
        '.agents/project.json': JSON.stringify({ name: 'agents' }),
      },
    });
    try {
      expect(getProjects(fixture.dir)).toEqual(['agents', 'github']);
    } finally {
      fixture.cleanup();
    }
  });

  it('strips the npm scope prefix from scoped project names', () => {
    const fixture = createTempFixture({
      prefix: 'nx-scopes-scoped-',
      files: {
        'libs/pkg/project.json': JSON.stringify({ name: '@workspace/pkg' }),
      },
    });
    try {
      expect(getProjects(fixture.dir)).toEqual(['pkg']);
    } finally {
      fixture.cleanup();
    }
  });

  it('falls back to the directory name when the manifest has no name', () => {
    const fixture = createTempFixture({
      prefix: 'nx-scopes-unnamed-',
      files: {
        'apps/unnamed/project.json': JSON.stringify({ tags: ['kind:app'] }),
      },
    });
    try {
      expect(getProjects(fixture.dir)).toEqual(['unnamed']);
    } finally {
      fixture.cleanup();
    }
  });

  it('throws with the manifest path when project.json is malformed', () => {
    const fixture = createTempFixture({
      prefix: 'nx-scopes-malformed-',
      files: {
        'apps/broken/project.json': '{ not json',
      },
    });
    try {
      expect(() => getProjects(fixture.dir)).toThrow(
        /apps[/\\]broken[/\\]project\.json/,
      );
    } finally {
      fixture.cleanup();
    }
  });

  it('matches the nx project graph for the real workspace', () => {
    const graphOutput = execFileSync(
      'pnpm',
      ['exec', 'nx', 'show', 'projects', '--json'],
      {
        cwd: workspaceRoot,
        encoding: 'utf8',
        // Daemon có thể serve graph stale ngay sau khi thêm project; tính
        // graph tươi để canary không đổi theo vòng đời daemon.
        env: { ...process.env, NX_DAEMON: 'false' },
      },
    );
    // getProjects trả sort tăng dần để danh sách scope trong error message
    // deterministic; nx trả theo thứ tự graph nên phải sort lại trước khi so.
    const expected = (JSON.parse(graphOutput) as string[]).sort();
    expect(getProjects(workspaceRoot)).toEqual(expected);
  });
});
