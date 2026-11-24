import { describe, expect, it } from 'vitest';

import { parseBash } from './bash-parser';

describe('bash-parser adapter', () => {
  it('extracts argv and env assignments', async () => {
    await expect(parseBash('GIT_DIR=/tmp/.git git push')).resolves.toEqual({
      status: 'ok',
      commands: [
        {
          argv: ['git', 'push'],
          envAssignments: [{ name: 'GIT_DIR', value: '/tmp/.git' }],
        },
      ],
    });
  });

  it('strips quotes but keeps message text intact', async () => {
    const outcome = await parseBash('git commit -m "a && b; c | d"');
    expect(outcome).toMatchObject({
      status: 'ok',
      commands: [{ argv: ['git', 'commit', '-m', 'a && b; c | d'] }],
    });
  });

  it('strips single quotes (raw_string)', async () => {
    const outcome = await parseBash("git commit -m 'plain message'");
    expect(outcome).toMatchObject({
      status: 'ok',
      commands: [{ argv: ['git', 'commit', '-m', 'plain message'] }],
    });
  });

  it('extracts concatenated option=value forms', async () => {
    const outcome = await parseBash('git commit --message="x; y" -q');
    expect(outcome.status).toBe('ok');
    expect(outcome).toMatchObject({
      commands: [{ argv: ['git', 'commit', '--message=x; y', '-q'] }],
    });
  });

  it('reports opaque for double-quoted strings containing expansions', async () => {
    await expect(parseBash('git commit -m "$(date)"')).resolves.toMatchObject({
      status: 'opaque',
    });
  });

  it('reports opaque for lists, pipelines, subshells, substitutions', async () => {
    await expect(
      parseBash('git add . && git commit -m x'),
    ).resolves.toMatchObject({
      status: 'opaque',
      reason: 'unsupported top-level construct: list',
    });
    await expect(parseBash('git log | wc -l')).resolves.toMatchObject({
      status: 'opaque',
      reason: 'unsupported top-level construct: pipeline',
    });
    await expect(parseBash('(git commit -m x)')).resolves.toMatchObject({
      status: 'opaque',
      reason: 'unsupported top-level construct: subshell',
    });
    await expect(parseBash('echo $(git commit -m x)')).resolves.toMatchObject({
      status: 'opaque',
      reason: 'unsupported construct in command: command_substitution',
    });
  });

  it('reports opaque for background & and statement separators', async () => {
    await expect(parseBash('git commit -m x &')).resolves.toMatchObject({
      status: 'opaque',
      reason: 'anonymous syntax node: &',
    });
    await expect(parseBash('git status; git push')).resolves.toMatchObject({
      status: 'opaque',
      reason: 'anonymous syntax node: ;',
    });
  });

  it('reports error for malformed syntax (fail closed)', async () => {
    await expect(parseBash('this is ( not bash')).resolves.toMatchObject({
      status: 'error',
      reason: 'bash syntax error',
    });
  });

  it('ignores comments', async () => {
    await expect(parseBash('# just a note\ngit status')).resolves.toMatchObject(
      {
        status: 'ok',
      },
    );
  });
});
