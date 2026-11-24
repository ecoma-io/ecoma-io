import { describe, expect, it } from 'vitest';

import { findGitSubcommand, normalizeArgv0, splitEnvAssignments } from './ir';

describe('normalizeArgv0', () => {
  it('returns the plain binary name', () => {
    expect(normalizeArgv0(['git', 'commit'])).toBe('git');
    expect(normalizeArgv0(['/usr/bin/git', 'push'])).toBe('git');
  });

  it('strips allowed wrapper prefixes', () => {
    expect(normalizeArgv0(['env', 'git', 'commit'])).toBe('git');
    expect(normalizeArgv0(['command', 'git', 'commit'])).toBe('git');
    expect(normalizeArgv0(['exec', 'git', 'commit'])).toBe('git');
    expect(normalizeArgv0(['nice', 'git', 'commit'])).toBe('git');
    expect(normalizeArgv0(['sudo', 'git', 'push'])).toBe('git');
    expect(normalizeArgv0(['timeout', '30', 'git', 'push'])).toBe('git');
  });

  it('returns undefined for empty argv', () => {
    expect(normalizeArgv0([])).toBeUndefined();
  });
});

describe('splitEnvAssignments', () => {
  it('splits leading KEY=VALUE tokens', () => {
    expect(splitEnvAssignments(['FOO=1', 'BAR=x y', 'git', 'push'])).toEqual({
      envAssignments: [
        { name: 'FOO', value: '1' },
        { name: 'BAR', value: 'x y' },
      ],
      rest: ['git', 'push'],
    });
  });

  it('returns empty for argv without assignments', () => {
    expect(splitEnvAssignments(['git', 'commit'])).toEqual({
      envAssignments: [],
      rest: ['git', 'commit'],
    });
  });
});

describe('findGitSubcommand', () => {
  it('finds the subcommand after global options', () => {
    expect(findGitSubcommand(['git', 'commit'])).toEqual({
      index: 1,
      name: 'commit',
    });
    expect(findGitSubcommand(['git', '-C', 'sub', 'commit'])).toEqual({
      index: 3,
      name: 'commit',
    });
    expect(findGitSubcommand(['git', '--paginate', 'log'])).toEqual({
      index: 2,
      name: 'log',
    });
  });

  it('finds subcommand after wrapper prefixes', () => {
    expect(findGitSubcommand(['sudo', 'git', 'push'])).toEqual({
      index: 2,
      name: 'push',
    });
  });

  it('returns undefined for non-git commands', () => {
    expect(findGitSubcommand(['ls', '-la'])).toBeUndefined();
  });

  it('returns undefined after -- pathspec separator', () => {
    expect(findGitSubcommand(['git', '--', 'file'])).toBeUndefined();
  });

  it('returns undefined when only options are present', () => {
    expect(findGitSubcommand(['git', '-C', 'sub'])).toBeUndefined();
  });
});
