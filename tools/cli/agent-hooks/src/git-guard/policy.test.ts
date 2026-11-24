import { describe, expect, it } from 'vitest';

import { evaluateCommands } from './policy';
import { parseBash } from './bash-parser';

/**
 * @returns `'allow'` hoặc `'block'` tuỳ verdict của policy.
 */
async function verdict(command: string): Promise<'allow' | 'block'> {
  const outcome = await parseBash(command);
  if (outcome.status !== 'ok') return 'block';
  return evaluateCommands(outcome.commands).verdict;
}

describe('git-guard policy', () => {
  it('allows a standalone commit and push', async () => {
    await expect(verdict('git commit -m "msg"')).resolves.toBe('allow');
    await expect(verdict('git push origin main')).resolves.toBe('allow');
  });

  it('allows git global options before subcommands', async () => {
    await expect(verdict('git -C sub commit -m x')).resolves.toBe('allow');
    await expect(verdict('git --paginate log')).resolves.toBe('allow');
  });

  it('allows shell metacharacters inside quoted commit messages', async () => {
    await expect(verdict('git commit -m "a && b; c | d"')).resolves.toBe(
      'allow',
    );
    await expect(verdict('git commit --message="x; y" -q')).resolves.toBe(
      'allow',
    );
  });

  it('allows multiline commands with continuation', async () => {
    await expect(verdict('git commit -m "line1\nline2"')).resolves.toBe(
      'allow',
    );
  });

  it('allows unrelated read-only git operations and pipelines of them', async () => {
    await expect(verdict('git status')).resolves.toBe('allow');
    await expect(verdict('git add file.txt')).resolves.toBe('allow');
  });

  it('allows env-command prefix without assignment', async () => {
    await expect(verdict('env git commit -m x')).resolves.toBe('allow');
    await expect(verdict('/usr/bin/git commit -m x')).resolves.toBe('allow');
  });

  it('allows git config read', async () => {
    await expect(verdict('git config --get commit.gpgsign')).resolves.toBe(
      'allow',
    );
  });

  it('allows push -n (dry-run, pre-push hook still runs)', async () => {
    await expect(verdict('git push -n origin main')).resolves.toBe('allow');
  });

  it('allows non-git typos silently', async () => {
    await expect(verdict('git cmommit -m x')).resolves.toBe('allow');
  });

  it('blocks chained commands with &&, ||, ;', async () => {
    await expect(verdict('git add . && git commit -m x')).resolves.toBe(
      'block',
    );
    await expect(verdict('git commit -m x || echo f')).resolves.toBe('block');
    await expect(verdict('git status; git push')).resolves.toBe('block');
  });

  it('blocks pipelines containing a mutation', async () => {
    await expect(verdict('git push | wc -l')).resolves.toBe('block');
    await expect(verdict('git log | wc -l')).resolves.toBe('block');
  });

  it('blocks command substitution and subshells', async () => {
    await expect(verdict('echo $(git commit -m x)')).resolves.toBe('block');
    await expect(verdict('(git commit -m x)')).resolves.toBe('block');
    await expect(verdict('git commit -m "$(date)"')).resolves.toBe('block');
  });

  it('blocks background execution', async () => {
    await expect(verdict('git commit -m x &')).resolves.toBe('block');
  });

  it('blocks --no-verify and -n on commit', async () => {
    await expect(verdict('git commit --no-verify -m x')).resolves.toBe('block');
    await expect(verdict('git commit -n -m x')).resolves.toBe('block');
  });

  it('blocks -c and --config-env overrides', async () => {
    await expect(
      verdict('git -c core.hooksPath=/tmp/h commit -m x'),
    ).resolves.toBe('block');
    await expect(
      verdict('git --config-env=core.hooksPath=V commit'),
    ).resolves.toBe('block');
  });

  it('blocks GIT_* environment assignments', async () => {
    await expect(verdict('GIT_DIR=/tmp/.git git push')).resolves.toBe('block');
    await expect(verdict('GIT_CONFIG_COUNT=1 git commit -m x')).resolves.toBe(
      'block',
    );
  });

  it('blocks wrappers other than env around git mutations', async () => {
    await expect(verdict('sudo git push')).resolves.toBe('block');
  });

  it('blocks dynamic execution shells containing a git mutation', async () => {
    await expect(verdict('bash -c "git commit -m x"')).resolves.toBe('block');
    await expect(verdict('eval "git commit -m x"')).resolves.toBe('block');
  });

  it('blocks writes to protected git config keys but allows reads', async () => {
    await expect(verdict('git config commit.gpgsign false')).resolves.toBe(
      'block',
    );
    await expect(
      verdict('git config --global core.hooksPath /tmp/h'),
    ).resolves.toBe('block');
    await expect(verdict('git config --unset commit.gpgsign')).resolves.toBe(
      'block',
    );
  });

  it('allows non-commit/push git operations without isolation policy', async () => {
    await expect(verdict('git merge --no-verify origin/main')).resolves.toBe(
      'allow',
    );
    await expect(verdict('git commit-tree HEAD^{tree} -m x')).resolves.toBe(
      'allow',
    );
    await expect(
      verdict('git update-ref refs/heads/main HEAD~1'),
    ).resolves.toBe('allow');
    await expect(verdict('git replace HEAD HEAD~1')).resolves.toBe('allow');
  });

  it('blocks indirection through variables', async () => {
    await expect(verdict('c=git; $c commit -m x')).resolves.toBe('block');
  });

  it('blocks malformed bash syntax (fail closed)', async () => {
    await expect(verdict('this is ( not bash')).resolves.toBe('block');
  });

  it('blocks --add/--unset/--replace-all forms touching protected keys', async () => {
    await expect(
      verdict('git config --add commit.gpgsign false'),
    ).resolves.toBe('block');
    await expect(
      verdict('git config --unset-all user.signingkey'),
    ).resolves.toBe('block');
    await expect(
      verdict('git config --replace-all tag.gpgsign true'),
    ).resolves.toBe('block');
  });

  it('allows non-protected config writes', async () => {
    await expect(verdict('git config user.name Dev')).resolves.toBe('allow');
  });

  it('blocks multiple mutations in one line when parser sees them as flat commands', async () => {
    await expect(verdict('git commit -m x; git push')).resolves.toBe('block');
  });

  it('allows commands that never touch git', async () => {
    await expect(verdict('ls -la')).resolves.toBe('allow');
    await expect(verdict('echo hello')).resolves.toBe('allow');
  });

  it('blocks backslash-escaped subcommands (bash collapses escapes)', async () => {
    await expect(verdict('git co\\mm\\it -m x')).resolves.toBe('block');
    await expect(verdict('\\git commit -m x')).resolves.toBe('block');
  });

  it('blocks line continuations joining a subcommand name', async () => {
    await expect(verdict('git co\\\nmm\\\nit -m x')).resolves.toBe('block');
  });

  it('blocks carriage return smuggled into argv', async () => {
    await expect(verdict('git push\r')).resolves.toBe('block');
  });

  it('blocks argument-taking wrappers around git mutations', async () => {
    await expect(verdict('stdbuf -o0 git push')).resolves.toBe('block');
    await expect(verdict('flock /tmp/l git push')).resolves.toBe('block');
    await expect(verdict('nice git push')).resolves.toBe('block');
    await expect(verdict('timeout 30 git push')).resolves.toBe('block');
  });

  it('allows signal/timing wrappers that do not change execution semantics', async () => {
    await expect(verdict('nohup git push')).resolves.toBe('allow');
    await expect(verdict('setsid git push')).resolves.toBe('allow');
    await expect(verdict('time git push')).resolves.toBe('allow');
  });

  it('allows inert wrappers but blocks env with overrides around mutations', async () => {
    await expect(verdict('env git commit -m x')).resolves.toBe('allow');
    await expect(verdict('exec git commit -m x')).resolves.toBe('allow');
    await expect(verdict('nohup git commit -m x')).resolves.toBe('allow');
    await expect(verdict('env GIT_DIR=/tmp git push')).resolves.toBe('block');
    await expect(verdict('env PATH=/tmp/evil git commit -m x')).resolves.toBe(
      'block',
    );
  });
});
