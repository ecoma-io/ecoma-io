import { describe, expect, it } from 'vitest';

import { createEvidenceProbe } from './evidence-probe-fs';

describe('evidence probe git verification', () => {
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
});
