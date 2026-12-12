import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createGitRepo } from '@workspace/test-utils';
import {
  checkSupersession,
  loadSupersessionChanges,
} from '../src/supersession.ts';
import { knowledgePaths, writeYaml } from '../src/workspace.ts';
import type { KnowledgeArtifact } from '@workspace/knowledge-model';

const temporary: string[] = [];

let repo: ReturnType<typeof createGitRepo> | undefined;

function gitWorkspace(): { root: string; commit: (message: string) => void } {
  repo = createGitRepo({ initialCommit: false });
  temporary.push(repo.dir);
  return {
    root: repo.dir,
    commit: (message: string) => {
      repo?.git(['add', '-A']);
      repo?.git(['commit', '--allow-empty', '-m', message]);
    },
  };
}

afterEach(() => {
  while (temporary.length > 0) {
    const root = temporary.pop();
    if (root !== undefined) {
      rmSync(root, { recursive: true, force: true });
    }
  }
  repo = undefined;
});

function artifact(
  overrides: Partial<KnowledgeArtifact> = {},
): KnowledgeArtifact {
  return {
    id: 'identity:aggregate:otp-challenge',
    kind: 'aggregate',
    title: 'OTP Challenge',
    context: 'identity',
    status: 'approved',
    summary: 'Aggregate summary.',
    relations: [],
    sourceMappings: [],
    provenance: {
      origin: 'authored',
      author: 'john',
      createdAt: '2026-12-10',
      approval: { approvedBy: 'john', approvedAt: '2026-12-10' },
    },
    ...overrides,
  };
}

function writeArtifact(root: string, value: KnowledgeArtifact): string {
  const file = join(
    knowledgePaths(root).artifacts,
    'identity',
    `${value.id.replaceAll(':', '-')}.yaml`,
  );
  writeYaml(file, value);
  return file;
}

function loadAndCheck(root: string): string {
  const changes = loadSupersessionChanges(root, 'HEAD');
  const findings = changes
    .map((change) => checkSupersession(change))
    .filter((finding) => finding !== undefined);
  expect(findings.length).toBeLessThanOrEqual(1);
  return findings[0]?.message ?? '';
}

describe('checkSupersession', () => {
  it('flags in-place rewrites of summary, specs, relations and mappings', () => {
    const decisionSpec = {
      decision: 'keep OTP challenges short-lived',
      decidedBy: 'john',
      decidedAt: '2026-12-10',
      alternatives: [{ option: 'long-lived challenges', whyNot: 'weaker' }],
    };
    const before = artifact({
      decision: decisionSpec,
      relations: [
        { type: 'enforces', target: 'identity:invariant:otp-expires' },
      ],
      sourceMappings: [
        {
          role: 'aggregate-root',
          path: 'contexts/identity/business/src/otp-challenge.ts',
          symbol: 'OtpChallenge',
        },
      ],
    });

    const summaryRewrite = artifact({ ...before, summary: 'Changed summary.' });
    expect(
      checkSupersession({ file: 'f', before, after: summaryRewrite })?.message,
    ).toContain('rewrote "summary"');

    const specRewrite = artifact({
      ...before,
      decision: {
        ...decisionSpec,
        decision: 'allow long-lived challenges',
      },
    });
    expect(
      checkSupersession({ file: 'f', before, after: specRewrite })?.message,
    ).toContain('rewrote the "decision" spec');

    const addedSpec = artifact({ ...before, lifecycle: { states: ['open'] } });
    expect(
      checkSupersession({ file: 'f', before, after: addedSpec })?.message,
    ).toContain('rewrote the "lifecycle" spec');

    const retarget = artifact({
      ...before,
      relations: [
        { type: 'enforces', target: 'identity:invariant:something-else' },
      ],
    });
    expect(
      checkSupersession({ file: 'f', before, after: retarget })?.message,
    ).toContain(
      'removed or retargeted relation "enforces->identity:invariant:otp-expires"',
    );

    const mappingDrift = artifact({
      ...before,
      sourceMappings: [
        {
          role: 'aggregate-root',
          path: 'contexts/identity/business/src/otp-challenge.ts',
          symbol: 'RenamedChallenge',
        },
      ],
    });
    expect(
      checkSupersession({ file: 'f', before, after: mappingDrift })?.message,
    ).toContain('removed or retargeted source mapping');

    expect(
      checkSupersession({ file: 'f', before, after: undefined })?.message,
    ).toContain('deleted in place');

    expect(
      checkSupersession({ file: 'f', before: undefined, after: before }),
    ).toBeUndefined();
  });

  it('allows sanctioned in-place edits: supersession flip, additions, provenance', () => {
    const before = artifact({
      relations: [
        { type: 'enforces', target: 'identity:invariant:otp-expires' },
      ],
      sourceMappings: [
        {
          role: 'aggregate-root',
          path: 'contexts/identity/business/src/otp-challenge.ts',
          symbol: 'OtpChallenge',
        },
      ],
    });

    const flipped = artifact({
      ...before,
      status: 'superseded',
      supersededBy: 'identity:aggregate:otp-challenge-v2',
    });
    expect(
      checkSupersession({ file: 'f', before, after: flipped }),
    ).toBeUndefined();

    const enriched = artifact({
      ...before,
      relations: [
        ...before.relations,
        { type: 'emits', target: 'identity:domain-event:otp-expired' },
      ],
      sourceMappings: [
        ...before.sourceMappings,
        {
          role: 'state',
          path: 'contexts/identity/business/src/otp-state.ts',
          symbol: 'OtpState',
        },
      ],
      provenance: {
        origin: 'generated',
        author: 'knowledge-cli',
        createdAt: '2026-12-12',
        approval: { approvedBy: 'john', approvedAt: '2026-12-12' },
      },
    });
    expect(
      checkSupersession({ file: 'f', before, after: enriched }),
    ).toBeUndefined();
  });

  it('allows resolving an assumption in place, but flags any other assumption edit', () => {
    const before = artifact({
      kind: 'assumption',
      id: 'identity:assumption:claim-window-7-days',
      assumption: {
        claim: 'Consumers claim within 7 days.',
        owner: 'john',
        resolvingCheckpoint: 'dispute tactical design',
      },
    });

    const resolved = artifact({
      ...before,
      assumption: {
        claim: 'Consumers claim within 7 days.',
        owner: 'john',
        resolvingCheckpoint: 'dispute tactical design',
        resolvedBy: 'dispute-decision:business-rule:claim-window-168h',
        resolvedAt: '2026-12-12',
      },
    });
    expect(
      checkSupersession({ file: 'f', before, after: resolved }),
    ).toBeUndefined();

    const reResolved = artifact({
      ...resolved,
      assumption: {
        claim: 'Consumers claim within 7 days.',
        owner: 'john',
        resolvingCheckpoint: 'dispute tactical design',
        resolvedBy: 'dispute-decision:business-rule:claim-window-72h',
        resolvedAt: '2026-12-12',
      },
    });
    expect(
      checkSupersession({ file: 'f', before: resolved, after: reResolved })
        ?.message,
    ).toContain('rewrote the "assumption" spec');

    const rewritten = artifact({
      ...before,
      assumption: {
        claim: 'Consumers claim within 3 days.',
        owner: 'john',
        resolvingCheckpoint: 'dispute tactical design',
        resolvedBy: 'dispute-decision:business-rule:claim-window-168h',
        resolvedAt: '2026-12-12',
      },
    });
    expect(
      checkSupersession({ file: 'f', before, after: rewritten })?.message,
    ).toContain('rewrote the "assumption" spec');
  });
});

describe('loadSupersessionChanges', () => {
  it('diffs canonical artifacts against the base revision', () => {
    const { root, commit } = gitWorkspace();
    const file = writeArtifact(root, artifact());
    commit('base');

    expect(loadAndCheck(root)).toBe('');

    writeYaml(file, artifact({ summary: 'Changed summary.' }));
    expect(loadAndCheck(root)).toContain('rewrote "summary"');

    writeYaml(
      file,
      artifact({
        status: 'superseded',
        supersededBy: 'identity:aggregate:otp-challenge-v2',
      }),
    );
    expect(loadAndCheck(root)).toBe('');

    rmSync(file);
    expect(loadAndCheck(root)).toContain('deleted in place');

    writeYaml(
      file,
      artifact({
        status: 'superseded',
        supersededBy: 'identity:aggregate:otp-challenge-v2',
      }),
    );
    writeArtifact(root, artifact({ id: 'identity:aggregate:new-challenge' }));
    expect(loadAndCheck(root)).toBe('');
  });

  it('ignores files outside know/artifacts and non-yaml paths', () => {
    const { root, commit } = gitWorkspace();
    commit('base');
    writeFileSync(join(root, 'README.md'), 'changed\n', 'utf8');
    writeYaml(join(knowledgePaths(root).artifacts, 'note.txt'), 'changed\n');

    expect(loadSupersessionChanges(root, 'HEAD')).toEqual([]);
  });
});
