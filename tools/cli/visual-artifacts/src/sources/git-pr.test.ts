import { describe, expect, it } from 'vitest';

import type { AdapterContext, SourceRef } from '../domain/types';
import { gitPrSourceAdapter } from './git-pr';

const ABSENT_WORKSPACE = '/nonexistent/visual-artifacts-workspace';

const CONTEXT: AdapterContext = {
  workspaceRoot: ABSENT_WORKSPACE,
  log: () => undefined,
};

type GitPrRef = Extract<SourceRef, { kind: 'git-pr' }>;

function gitPrRef(overrides: Partial<GitPrRef> = {}): SourceRef {
  return {
    kind: 'git-pr',
    base: 'a'.repeat(40),
    head: 'b'.repeat(40),
    interpretation: 'interpretation.json',
    ...overrides,
  };
}

async function loadRef(ref: SourceRef): Promise<unknown> {
  return gitPrSourceAdapter.load(ref, CONTEXT);
}

describe('git-pr source adapter contract', () => {
  it('declares the git-pr source type for pr-walkthrough artifacts', () => {
    expect(gitPrSourceAdapter.sourceType).toBe('git-pr');
    expect(gitPrSourceAdapter.artifactTypeIds).toEqual(['pr-walkthrough']);
  });
});

describe('git-pr source ref validation', () => {
  it('rejects a source ref of a foreign kind', async () => {
    await expect(
      loadRef({ kind: 'inline', path: 'payload.json' }),
    ).rejects.toThrow(/requires a source ref of kind git-pr/u);
  });

  it('rejects an empty base ref', async () => {
    await expect(loadRef(gitPrRef({ base: '' }))).rejects.toThrow(
      /non-empty base and head refs/u,
    );
  });

  it('rejects a base ref longer than two hundred characters', async () => {
    await expect(loadRef(gitPrRef({ base: 'r'.repeat(201) }))).rejects.toThrow(
      /at most 200 characters/u,
    );
  });

  it('rejects a repository that does not look like owner/repo', async () => {
    await expect(
      loadRef(gitPrRef({ repository: 'not a repository' })),
    ).rejects.toThrow(/must look like owner\/repo/u);
  });
});
