import { afterEach, describe, expect, it, vi } from 'vitest';

import { createEvidenceProbe } from './evidence-probe-fs';

describe('evidence probe git verification', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  it('reports an existing commit object', () => {
    const probe = createEvidenceProbe('/virtual/workspace', {
      spawnGit: () => ({ status: 0, error: undefined }),
    });
    expect(probe.commitExists('0123456')).toBe(true);
  });

  it('reports a missing commit object', () => {
    const probe = createEvidenceProbe('/virtual/workspace', {
      spawnGit: () => ({ status: 128, error: undefined }),
    });
    expect(probe.commitExists('0123456')).toBe(false);
  });

  it('reports an unverifiable commit when git cannot spawn', () => {
    const probe = createEvidenceProbe('/virtual/workspace', {
      spawnGit: () => ({
        status: null,
        error: Object.assign(new Error('spawn git ENOENT'), {
          code: 'ENOENT',
        }),
      }),
    });
    expect(probe.commitExists('0123456')).toBe('unknown');
  });

  it('runs git cat-file with the commit suffix under the workspace root', () => {
    const calls: { command: string; args: readonly string[]; cwd: string }[] =
      [];
    const probe = createEvidenceProbe('/virtual/workspace', {
      spawnGit: (command, args, options) => {
        calls.push({ command, args, cwd: options.cwd });
        return { status: 0, error: undefined };
      },
    });
    probe.commitExists('deadbeef');
    expect(calls).toEqual([
      {
        command: 'git',
        args: ['cat-file', '-e', 'deadbeef^{commit}'],
        cwd: '/virtual/workspace',
      },
    ]);
  });

  it('spawns git without inherited repository state env', () => {
    vi.stubEnv('GIT_DIR', '/elsewhere/.git');
    vi.stubEnv('GIT_INDEX_FILE', '/elsewhere/.git/index');
    vi.stubEnv('GIT_CONFIG_GLOBAL', '/kept/gitconfig');
    const seen: NodeJS.ProcessEnv[] = [];
    const probe = createEvidenceProbe('/virtual/workspace', {
      spawnGit: (command, args, options) => {
        seen.push(options.env);
        return { status: 0, error: undefined };
      },
    });
    probe.commitExists('deadbeef');
    expect(seen[0]?.GIT_DIR).toBeUndefined();
    expect(seen[0]?.GIT_INDEX_FILE).toBeUndefined();
    expect(seen[0]?.GIT_CONFIG_GLOBAL).toBe('/kept/gitconfig');
  });
});
