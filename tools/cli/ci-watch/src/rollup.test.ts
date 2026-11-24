import { describe, expect, it } from 'vitest';

import {
  classifyRollup,
  normalizeRollupNode,
  type CheckNode,
} from './rollup.ts';

describe('normalizeRollupNode', () => {
  it('normalizes a completed CheckRun', () => {
    expect(
      normalizeRollupNode({
        __typename: 'CheckRun',
        name: 'ci/lint',
        status: 'COMPLETED',
        conclusion: 'FAILURE',
      }),
    ).toEqual({ name: 'ci/lint', status: 'COMPLETED', conclusion: 'FAILURE' });
  });

  it('maps a successful StatusContext to a completed check', () => {
    expect(
      normalizeRollupNode({
        __typename: 'StatusContext',
        context: 'codecov',
        state: 'SUCCESS',
      }),
    ).toEqual({ name: 'codecov', status: 'COMPLETED', conclusion: 'SUCCESS' });
  });

  it('maps an EXPECTED StatusContext to a pending check', () => {
    expect(
      normalizeRollupNode({
        __typename: 'StatusContext',
        context: 'codecov',
        state: 'EXPECTED',
      }),
    ).toEqual({ name: 'codecov', status: 'PENDING', conclusion: null });
  });

  it('maps FAILURE and ERROR StatusContexts into failing checks', () => {
    const mustCheck = (
      node: ReturnType<typeof normalizeRollupNode>,
    ): CheckNode => {
      if (node === null) throw new Error('expected a check node');
      return node;
    };
    const verdict = classifyRollup([
      mustCheck(
        normalizeRollupNode({
          __typename: 'StatusContext',
          context: 'codecov',
          state: 'FAILURE',
        }),
      ),
      mustCheck(
        normalizeRollupNode({
          __typename: 'StatusContext',
          context: 'coverage',
          state: 'ERROR',
        }),
      ),
    ]);
    expect(verdict.terminal).toBe(true);
    expect(verdict.failed).toBe(true);
    expect(verdict.failing).toEqual(['codecov', 'coverage']);
  });

  it('returns null for a numeric name and an empty context', () => {
    expect(
      normalizeRollupNode({ __typename: 'CheckRun', name: 42 }),
    ).toBeNull();
    expect(
      normalizeRollupNode({ __typename: 'StatusContext', context: '' }),
    ).toBeNull();
  });

  it('returns null for nodes without a usable name', () => {
    expect(normalizeRollupNode({ __typename: 'CheckRun' })).toBeNull();
    expect(normalizeRollupNode({ name: '' })).toBeNull();
  });
});

describe('classifyRollup', () => {
  it('treats an empty rollup as not terminal', () => {
    const verdict = classifyRollup([]);
    expect(verdict.terminal).toBe(false);
    expect(verdict.total).toBe(0);
  });

  it('passes when every check concluded SUCCESS, NEUTRAL or SKIPPED', () => {
    const verdict = classifyRollup([
      { name: 'a', status: 'COMPLETED', conclusion: 'SUCCESS' },
      { name: 'b', status: 'COMPLETED', conclusion: 'NEUTRAL' },
      { name: 'c', status: 'COMPLETED', conclusion: 'SKIPPED' },
    ]);
    expect(verdict.terminal).toBe(true);
    expect(verdict.failed).toBe(false);
  });

  it('fails on FAILURE, CANCELLED and TIMED_OUT conclusions', () => {
    const verdict = classifyRollup([
      { name: 'a', status: 'COMPLETED', conclusion: 'SUCCESS' },
      { name: 'b', status: 'COMPLETED', conclusion: 'FAILURE' },
      { name: 'c', status: 'COMPLETED', conclusion: 'TIMED_OUT' },
      { name: 'd', status: 'COMPLETED', conclusion: 'CANCELLED' },
    ]);
    expect(verdict.terminal).toBe(true);
    expect(verdict.failed).toBe(true);
    expect(verdict.failing).toEqual(['b', 'c']);
    expect(verdict.cancelled).toEqual(['d']);
  });

  it('separates a cancelled-only rollup from real failures and counts passes', () => {
    const verdict = classifyRollup([
      { name: 'a', status: 'COMPLETED', conclusion: 'CANCELLED' },
      { name: 'b', status: 'COMPLETED', conclusion: 'SKIPPED' },
    ]);
    expect(verdict.terminal).toBe(true);
    expect(verdict.failed).toBe(true);
    expect(verdict.failing).toEqual([]);
    expect(verdict.cancelled).toEqual(['a']);
    expect(verdict.passed).toBe(0);
  });

  it('counts only SUCCESS conclusions as passed', () => {
    const verdict = classifyRollup([
      { name: 'a', status: 'COMPLETED', conclusion: 'SUCCESS' },
      { name: 'b', status: 'COMPLETED', conclusion: 'SUCCESS' },
      { name: 'c', status: 'COMPLETED', conclusion: 'SKIPPED' },
    ]);
    expect(verdict.passed).toBe(2);
  });

  it('is NOT terminal while a check is running even if it carries an old FAILURE conclusion', () => {
    const verdict = classifyRollup([
      { name: 'a', status: 'COMPLETED', conclusion: 'SUCCESS' },
      { name: 'ci/test', status: 'IN_PROGRESS', conclusion: 'FAILURE' },
    ]);
    expect(verdict.terminal).toBe(false);
    expect(verdict.active).toEqual(['ci/test']);
    expect(verdict.rerunning).toEqual(['ci/test']);
    expect(verdict.failing).toEqual([]);
  });

  it('treats QUEUED/WAITING/PENDING statuses as active', () => {
    const verdict = classifyRollup([
      { name: 'a', status: 'QUEUED', conclusion: null },
      { name: 'b', status: 'WAITING', conclusion: null },
      { name: 'c', status: 'PENDING', conclusion: null },
    ]);
    expect(verdict.terminal).toBe(false);
    expect(verdict.active).toEqual(['a', 'b', 'c']);
    expect(verdict.rerunning).toEqual([]);
  });

  it('treats COMPLETED with a null conclusion as ambiguous and not terminal', () => {
    const verdict = classifyRollup([
      { name: 'a', status: 'COMPLETED', conclusion: null },
    ]);
    expect(verdict.terminal).toBe(false);
    expect(verdict.ambiguous).toEqual(['a']);
  });
});
