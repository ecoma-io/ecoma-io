import { describe, expect, it } from 'vitest';

import { evaluatePayload, fallbackVerdict } from './git-guard-command';

describe('git-guard payload evaluation', () => {
  it('blocks when payload has no command field (fail closed)', async () => {
    await expect(evaluatePayload({ tool_input: null })).resolves.toMatchObject({
      action: 'block',
    });
    await expect(evaluatePayload({})).resolves.toMatchObject({
      action: 'block',
    });
    await expect(evaluatePayload({ tool_input: {} })).resolves.toMatchObject({
      action: 'block',
    });
  });

  it('allows a clean commit command from a Claude Code payload', async () => {
    await expect(
      evaluatePayload({
        tool_input: {
          command: 'git commit -m "fix: parser"',
          description: 'commit',
        },
      }),
    ).resolves.toEqual({ action: 'allow' });
  });

  it('blocks a chained git push from an OpenCode payload', async () => {
    const result = await evaluatePayload({
      tool_input: { command: 'git add . && git push', workdir: '.' },
    });
    expect(result.action).toBe('block');
  });

  it('blocks unparseable commands (fail closed)', async () => {
    await expect(
      evaluatePayload({ tool_input: { command: 'this is ( not bash' } }),
    ).resolves.toMatchObject({ action: 'block' });
  });

  it('fallback pre-filter blocks git mutations after infrastructure failure', () => {
    expect(
      fallbackVerdict('git commit -m x', 'simulated failure'),
    ).toMatchObject({
      action: 'block',
    });
    expect(fallbackVerdict('ls -la', 'simulated failure')).toMatchObject({
      action: 'allow',
    });
  });
});
