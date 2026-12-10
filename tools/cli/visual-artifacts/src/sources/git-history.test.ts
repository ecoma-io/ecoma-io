import { describe, expect, it } from 'vitest';

import { ArtifactError } from '../domain/errors';
import { mapGitHistory, parseGitLog } from './git-history';

describe('git log parsing', () => {
  it('parses tab separated commit lines', () => {
    const stdout = [
      '5a3836eabcd\t2026-11-01\trefactor: remove docs',
      '09f40da12ab\t2026-11-02\tfeat: add tokens',
    ].join('\n');
    expect(parseGitLog(stdout)).toEqual([
      {
        sha: '5a3836eabcd',
        date: '2026-11-01',
        subject: 'refactor: remove docs',
      },
      { sha: '09f40da12ab', date: '2026-11-02', subject: 'feat: add tokens' },
    ]);
  });

  it('skips blank lines', () => {
    expect(parseGitLog('\nabc1234\t2026-01-01\tchore: x\n')).toEqual([
      { sha: 'abc1234', date: '2026-01-01', subject: 'chore: x' },
    ]);
  });

  it('parses full SHA-1 and SHA-256 commit hashes', () => {
    const sha1 = '0123456789abcdef0123456789abcdef01234567';
    const sha256 =
      '5a3836ec06aac5e5171b79cb96a2178be9ecdd65217476bc3f3d2fc37a52e8b3';
    const commits = parseGitLog(
      [
        `${sha1}\t2026-11-01\tfeat: sha1 repo`,
        `${sha256}\t2026-11-02\tfeat: sha256 repo`,
      ].join('\n'),
    );
    expect(commits.map((commit) => commit.sha)).toEqual([sha1, sha256]);
    expect(mapGitHistory(commits).events.map((event) => event.id)).toEqual([
      `commit-${sha1.slice(0, 12)}`,
      `commit-${sha256.slice(0, 12)}`,
    ]);
  });

  it('rejects a line whose sha is not hexadecimal', () => {
    expect(() => parseGitLog('zzzz\t2026-01-01\tchore: x')).toThrow(
      ArtifactError,
    );
  });

  it('rejects a line whose date is not ISO', () => {
    expect(() => parseGitLog('abc1234\t01/02/2026\tchore: x')).toThrow(
      /unexpected git log line/u,
    );
  });
});

describe('git history mapping', () => {
  it('builds a development-history payload sorted by date', () => {
    const payload = mapGitHistory([
      { sha: 'bbbb2222cccc', date: '2026-11-02', subject: 'feat: b' },
      { sha: 'aaaa1111dddd', date: '2026-11-01', subject: 'feat: a' },
    ]);
    expect(payload.title).toBe('Repository Development History');
    expect(payload.ontology).toBe('development-history');
    expect(payload.events.map((event) => event.id)).toEqual([
      'commit-aaaa1111dddd',
      'commit-bbbb2222cccc',
    ]);
    expect(payload.events[0]?.refs).toEqual([
      { kind: 'commit', ref: 'aaaa1111dddd' },
    ]);
  });
});
