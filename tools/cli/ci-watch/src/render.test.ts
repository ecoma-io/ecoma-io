import { describe, expect, it } from 'vitest';

import {
  renderEvidence,
  renderHeader,
  renderRerunningNote,
  renderState,
  renderVerdictBlock,
  verdictCiFail,
  verdictCiSuccess,
  verdictError,
  verdictMerged,
  verdictNoChecks,
  verdictNotTerminal,
  verdictTimeout,
} from './render.ts';
import type { CheckNode, RollupVerdict } from './rollup.ts';

const check = (
  name: string,
  status: string,
  conclusion: string | null,
): CheckNode => ({
  name,
  status,
  conclusion,
});

const verdictOf = (over: Partial<RollupVerdict>): RollupVerdict => ({
  total: 2,
  active: [],
  failing: [],
  cancelled: [],
  passed: 2,
  rerunning: [],
  ambiguous: [],
  terminal: true,
  failed: false,
  ...over,
});

describe('renderEvidence', () => {
  it('emits one status-only line per check with null rendered literally', () => {
    const lines = renderEvidence([
      check('ci/lint', 'COMPLETED', 'FAILURE'),
      check('ci/test', 'IN_PROGRESS', null),
    ]);
    expect(lines).toEqual([
      'EVIDENCE ci/lint|COMPLETED|FAILURE',
      'EVIDENCE ci/test|IN_PROGRESS|null',
    ]);
  });
});

describe('renderHeader', () => {
  it('carries mode, pr, short head, repo and budgets', () => {
    const [line] = renderHeader({
      mode: 'watch',
      pr: 518,
      runMode: false,
      head: 'abcdefghijklmnop',
      repo: 'ecoma-io/ecoma',
      intervalSeconds: 20,
      timeoutSeconds: 1800,
    });
    expect(line).toBe(
      'CI-WATCH mode=watch pr=518 head=abcdefgh repo=ecoma-io/ecoma interval=20s timeout=1800s',
    );
  });
});

describe('renderState', () => {
  it('reports counts per category', () => {
    const line = renderState(
      verdictOf({
        total: 4,
        active: ['a', 'b'],
        failing: [],
        rerunning: ['b'],
        ambiguous: [],
        terminal: false,
      }),
    );
    expect(line).toBe(
      'STATE total=4 active=2 failing=0 rerunning=1 ambiguous=0',
    );
  });
});

describe('renderRerunningNote', () => {
  it('explains that the old conclusion is stale during a rerun', () => {
    const line = renderRerunningNote(['ci/test']);
    expect(line).toContain('rerun-in-progress checks=ci/test');
    expect(line).toContain('STALE');
    expect(line).toContain('gh pr checks');
  });
});

describe('renderVerdictBlock', () => {
  it('omits evidence, notes and next when they are not provided', () => {
    const lines = renderVerdictBlock({
      verdict: 'NOT_TERMINAL',
      why: 'some reason',
    });
    expect(lines).toEqual(['VERDICT NOT_TERMINAL', 'WHY some reason']);
  });
});

describe('verdict blocks', () => {
  it('CI_SUCCESS explains the terminal test and names the authoritative source', () => {
    const lines = verdictCiSuccess(verdictOf({ total: 3, passed: 3 }), [
      check('a', 'COMPLETED', 'SUCCESS'),
    ]);
    expect(lines[0]).toBe('VERDICT CI_SUCCESS');
    expect(lines.some((l) => l.startsWith('WHY all 3 checks'))).toBe(true);
    expect(
      lines.some((l) => l.includes('authoritative-source=statusCheckRollup')),
    ).toBe(true);
    expect(lines.at(-1)?.startsWith('NEXT ')).toBe(true);
  });

  it('CI_SUCCESS with zero passing checks warns that nothing was verified', () => {
    const lines = verdictCiSuccess(verdictOf({ total: 2, passed: 0 }), [
      check('meta', 'COMPLETED', 'SKIPPED'),
      check('docs', 'COMPLETED', 'NEUTRAL'),
    ]);
    expect(lines[0]).toBe('VERDICT CI_SUCCESS');
    expect(lines.some((l) => l.includes('0 checks actually ran'))).toBe(true);
    expect(lines.some((l) => l.includes('not "green"'))).toBe(true);
  });

  it('CI_SUCCESS notes when the PR is inside the merge queue', () => {
    const lines = verdictCiSuccess(
      verdictOf({ total: 1, passed: 1 }),
      [check('a', 'COMPLETED', 'SUCCESS')],
      'AWAITING_CHECKS',
    );
    expect(
      lines.some((l) => l.includes('merge-queue state=AWAITING_CHECKS')),
    ).toBe(true);
    expect(lines.some((l) => l.includes('mergedAt remains the only'))).toBe(
      true,
    );
  });

  it('CI_FAIL lists failing checks and teaches signature triage before rerunning', () => {
    const lines = verdictCiFail(
      verdictOf({ failing: ['ci/test'] }),
      [
        check('ci/lint', 'COMPLETED', 'SUCCESS'),
        check('ci/test', 'COMPLETED', 'FAILURE'),
      ],
      'deadbeef01',
    );
    expect(
      lines.some((l) => l.includes('EVIDENCE ci/test|COMPLETED|FAILURE')),
    ).toBe(true);
    expect(lines[0]).toBe('VERDICT CI_FAIL');
    expect(lines.some((l) => l.includes('failed checks: ci/test'))).toBe(true);
    expect(lines.some((l) => l.includes('gh run list --commit deadbeef'))).toBe(
      true,
    );
    expect(lines.some((l) => l.includes('per failure MODE'))).toBe(true);
    expect(lines.some((l) => l.includes('advisory-checks-included'))).toBe(
      true,
    );
  });

  it('CI_FAIL separates CANCELLED checks from real failures', () => {
    const lines = verdictCiFail(
      verdictOf({ failing: ['ci-gate'], cancelled: ['integration-test'] }),
      [
        check('ci-gate', 'COMPLETED', 'FAILURE'),
        check('integration-test', 'COMPLETED', 'CANCELLED'),
      ],
      'deadbeef01',
    );
    expect(
      lines.some((l) =>
        l.includes(
          "CANCELLED (usually a sibling's fail-fast, not its own bug): integration-test",
        ),
      ),
    ).toBe(true);
    expect(lines.some((l) => l.includes('failed checks: ci-gate'))).toBe(true);
  });

  it('MERGED keys the success signal on mergedAt, not mergeQueueEntry', () => {
    const lines = verdictMerged('2026-12-02T00:00:00Z');
    expect(lines[0]).toBe('VERDICT MERGED');
    expect(lines.some((l) => l.includes('mergedAt=2026-12-02T00:00:00Z'))).toBe(
      true,
    );
    expect(lines.some((l) => l.includes('mergeQueueEntry is NOT'))).toBe(true);
  });

  it('NO_CHECKS states that absence of checks is not success', () => {
    const lines = verdictNoChecks(120, 'abc1234567');
    expect(lines[0]).toBe('VERDICT NO_CHECKS');
    expect(lines.some((l) => l.includes('after 120s'))).toBe(true);
    expect(lines.some((l) => l.includes('NOT success'))).toBe(true);
  });

  it('TIMEOUT refuses to guess and tells the agent to resume', () => {
    const lines = verdictTimeout(
      verdictOf({ active: ['ci/test'], terminal: false }),
      1800,
    );
    expect(lines[0]).toBe('VERDICT TIMEOUT');
    expect(lines.some((l) => l.includes('still active (ci/test)'))).toBe(true);
    expect(lines.some((l) => l.includes('resume watching'))).toBe(true);
  });

  it('NOT_TERMINAL warns against reading old conclusions of active checks', () => {
    const lines = verdictNotTerminal(
      verdictOf({
        active: ['ci/test'],
        terminal: false,
        rerunning: ['ci/test'],
      }),
    );
    expect(lines[0]).toBe('VERDICT NOT_TERMINAL');
    expect(lines.some((l) => l.includes('rerun-in-progress'))).toBe(true);
    expect(
      lines.some((l) => l.includes('do not read the old conclusions')),
    ).toBe(true);
  });

  it('ERROR with an auth failure points at the gh-auth-device-login flow', () => {
    const lines = verdictError('gh: To get started with GitHub CLI...', true);
    expect(lines[0]).toBe('VERDICT ERROR');
    expect(lines.some((l) => l.includes('gh-auth-device-login'))).toBe(true);
    expect(lines.some((l) => l.includes('never read or echo the token'))).toBe(
      true,
    );
  });

  it('ERROR without an auth failure teaches the inline-query test', () => {
    const lines = verdictError('GraphQL: Bad request', false);
    expect(lines.some((l) => l.includes('test it inline once'))).toBe(true);
  });

  it('ERROR trims a long stderr to a single readable line', () => {
    const longStderr = `gh: ${'x'.repeat(400)}`;
    const lines = verdictError(longStderr, false);
    const why = lines.find((l) => l.startsWith('WHY ')) ?? '';
    expect(why.length).toBeLessThan(350);
    expect(why).toContain('…');
    expect(why).not.toContain('x'.repeat(301));
  });
});
