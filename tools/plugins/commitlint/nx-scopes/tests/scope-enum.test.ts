import { parse } from '@commitlint/parse';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTempFixture } from '@workspace/test-utils';
import { scopeEnum } from '../src/rules/scope-enum';

const parsed = (scope?: string) =>
  parse(scope === undefined ? 'feat: subject' : `feat(${scope}): subject`);

const fixtures: { cleanup(): void }[] = [];

function createFixture(files: Record<string, string>): string {
  const fixture = createTempFixture({ files, prefix: 'nx-scopes-rule-' });
  fixtures.push(fixture);
  return fixture.dir;
}

function withWorkspaceRoot<T>(dir: string, run: () => T): T {
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
  try {
    return run();
  } finally {
    cwd.mockRestore();
  }
}

afterEach(() => {
  for (const fixture of fixtures.splice(0)) {
    fixture.cleanup();
  }
});

describe('scopeEnum', () => {
  it('passes when the commit has no scope', async () => {
    expect(scopeEnum(await parsed(), 'always', { extras: [] })).toEqual([true]);
  });

  it('skips the project walk when the commit has no scope', async () => {
    const commit = await parsed();
    const root = createFixture({ 'apps/broken/project.json': '{ not json' });

    const [valid] = withWorkspaceRoot(root, () =>
      scopeEnum(commit, 'always', { extras: [] }),
    );

    expect(valid).toBe(true);
  });

  it('passes a scoped commit when the workspace declares no projects', async () => {
    const commit = await parsed('bogus');
    const root = createFixture({});

    const [valid] = withWorkspaceRoot(root, () =>
      scopeEnum(commit, 'always', { extras: [] }),
    );

    expect(valid).toBe(true);
  });

  it('fails with the allowed list when the scope is unknown', async () => {
    const [valid, message] = scopeEnum(await parsed('bogus'), 'always', {
      extras: ['release'],
    }) as [boolean, string];
    expect(valid).toBe(false);
    expect(message).toContain('scope must be one of [');
    expect(message).toContain('release');
  });

  it('accepts an extra scope declared in options', async () => {
    const [valid] = scopeEnum(await parsed('release'), 'always', {
      extras: ['release'],
    });
    expect(valid).toBe(true);
  });

  it('rejects a comma-separated multi-project scope with the single-project message', async () => {
    const commit = await parsed('console-site,home-site');
    const root = createFixture({
      'apps/webs/console-site/project.json': '{"name": "console-site"}',
      'apps/webs/home-site/project.json': '{"name": "home-site"}',
    });

    const [valid, message] = withWorkspaceRoot(root, () =>
      scopeEnum(commit, 'always', { extras: [] }),
    ) as [boolean, string];

    expect(valid).toBe(false);
    expect(message).toContain('exactly one project');
  });

  it('rejects a comma-separated scope with an optional space after the comma', async () => {
    const commit = await parsed('console-site, home-site');
    const root = createFixture({
      'apps/webs/console-site/project.json': '{"name": "console-site"}',
      'apps/webs/home-site/project.json': '{"name": "home-site"}',
    });

    const [valid] = withWorkspaceRoot(root, () =>
      scopeEnum(commit, 'always', { extras: [] }),
    );

    expect(valid).toBe(false);
  });

  it('rejects a comma-separated scope mixing declared and unknown tokens', async () => {
    const commit = await parsed('console-site,bogus');
    const root = createFixture({
      'apps/webs/console-site/project.json': '{"name": "console-site"}',
    });

    const [valid, message] = withWorkspaceRoot(root, () =>
      scopeEnum(commit, 'always', { extras: [] }),
    ) as [boolean, string];

    expect(valid).toBe(false);
    expect(message).toContain('exactly one project');
  });

  it('inverts the result for the never condition', async () => {
    const [valid, message] = scopeEnum(await parsed('release'), 'never', {
      extras: ['release'],
    }) as [boolean, string];
    expect(valid).toBe(false);
    expect(message).toContain('scope must not be one of [');
  });
});
