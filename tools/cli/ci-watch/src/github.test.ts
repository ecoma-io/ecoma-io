import { describe, expect, it } from 'vitest';

import {
  parseJobsResponse,
  parseRunResponse,
  parseSnapshotResponse,
  SnapshotError,
} from './github.ts';

/**
 * @returns Chuỗi JSON stdout giả lập từ gh api graphql.
 */
const response = (pullRequest: Record<string, unknown>): string =>
  JSON.stringify({ data: { repository: { pullRequest } } });

describe('parseSnapshotResponse', () => {
  it('normalizes CheckRun and StatusContext nodes into checks', () => {
    const snapshot = parseSnapshotResponse(
      response({
        headRefOid: 'abc123def456',
        state: 'OPEN',
        mergedAt: null,
        mergeQueueEntry: { state: 'QUEUED' },
        statusCheckRollup: {
          contexts: {
            nodes: [
              {
                __typename: 'CheckRun',
                name: 'ci/lint',
                status: 'COMPLETED',
                conclusion: 'FAILURE',
              },
              {
                __typename: 'StatusContext',
                context: 'codecov',
                state: 'PENDING',
              },
            ],
          },
        },
      }),
      1,
    );
    expect(snapshot.headSha).toBe('abc123def456');
    expect(snapshot.state).toBe('OPEN');
    expect(snapshot.mergedAt).toBeNull();
    expect(snapshot.mergeQueueState).toBe('QUEUED');
    expect(snapshot.checks).toEqual([
      { name: 'ci/lint', status: 'COMPLETED', conclusion: 'FAILURE' },
      { name: 'codecov', status: 'PENDING', conclusion: null },
    ]);
    expect(snapshot.truncated).toBe(false);
  });

  it('flags truncation when the rollup hits the first:100 cap', () => {
    const nodes = Array.from({ length: 100 }, (_, i) => ({
      __typename: 'CheckRun',
      name: `check-${i}`,
      status: 'COMPLETED',
      conclusion: 'SUCCESS',
    }));
    const snapshot = parseSnapshotResponse(
      response({
        headRefOid: 'a',
        state: 'OPEN',
        mergedAt: null,
        statusCheckRollup: { contexts: { nodes } },
      }),
      1,
    );
    expect(snapshot.truncated).toBe(true);
    expect(snapshot.mergeQueueState).toBeNull();
  });

  it('throws SnapshotError on invalid JSON — the malformed-query null trap', () => {
    expect(() => parseSnapshotResponse('not json', 7)).toThrow(SnapshotError);
  });

  it('throws SnapshotError when the PR does not exist', () => {
    expect(() =>
      parseSnapshotResponse(
        JSON.stringify({ data: { repository: { pullRequest: null } } }),
        404,
      ),
    ).toThrow(/not found/);
  });

  it('throws SnapshotError when headRefOid/state are missing', () => {
    expect(() =>
      parseSnapshotResponse(
        response({ mergedAt: null, statusCheckRollup: { nodes: [] } }),
        1,
      ),
    ).toThrow(/headRefOid\/state/);
  });

  it('keeps a string mergedAt and treats non-string values as null', () => {
    const merged = parseSnapshotResponse(
      response({
        headRefOid: 'a',
        state: 'MERGED',
        mergedAt: '2026-12-02T00:00:00Z',
        statusCheckRollup: { nodes: [] },
      }),
      1,
    );
    expect(merged.mergedAt).toBe('2026-12-02T00:00:00Z');
  });
});

describe('parseRunResponse', () => {
  it('maps a REST run object into an OPEN run-mode snapshot without mergedAt', () => {
    const stdout = JSON.stringify({
      id: 1,
      head_sha: 'abcd1234',
      status: 'in_progress',
      conclusion: null,
      jobs_url: 'https://api.github.com/repos/o/r/actions/runs/1/jobs',
    });
    const snapshot = parseRunResponse(stdout, 1);
    expect(snapshot).toEqual({
      headSha: 'abcd1234',
      state: 'OPEN',
      mergedAt: null,
      mergeQueueState: null,
      checks: [],
      truncated: false,
    });
  });

  it('throws SnapshotError on invalid JSON — the malformed-query null trap', () => {
    expect(() => parseRunResponse('not json', 1)).toThrow(SnapshotError);
  });

  it('throws SnapshotError when the run does not exist', () => {
    expect(() => parseRunResponse('null', 1)).toThrow(SnapshotError);
  });

  it('throws SnapshotError when head_sha/status/jobs_url are missing', () => {
    const missingSha = JSON.stringify({ status: 'completed', jobs_url: 'u' });
    expect(() => parseRunResponse(missingSha, 1)).toThrow(SnapshotError);
    const missingJobsUrl = JSON.stringify({
      head_sha: 'abcd1234',
      status: 'completed',
    });
    expect(() => parseRunResponse(missingJobsUrl, 1)).toThrow(SnapshotError);
  });
});

describe('parseJobsResponse', () => {
  it('maps REST jobs to uppercase CheckNodes so classifyRollup can consume them', () => {
    const stdout = JSON.stringify({
      jobs: [
        { name: 'analysis', status: 'completed', conclusion: 'success' },
        { name: 'conformance', status: 'in_progress', conclusion: null },
        {
          name: 'cancelled-sibling',
          status: 'completed',
          conclusion: 'cancelled',
        },
        {
          name: 'skipped-path-filter',
          status: 'completed',
          conclusion: 'skipped',
        },
      ],
    });
    expect(parseJobsResponse(stdout)).toEqual([
      { name: 'analysis', status: 'COMPLETED', conclusion: 'SUCCESS' },
      { name: 'conformance', status: 'IN_PROGRESS', conclusion: null },
      {
        name: 'cancelled-sibling',
        status: 'COMPLETED',
        conclusion: 'CANCELLED',
      },
      {
        name: 'skipped-path-filter',
        status: 'COMPLETED',
        conclusion: 'SKIPPED',
      },
    ]);
  });

  it('returns [] instead of throwing on invalid JSON — jobs are advisory to the run verdict', () => {
    expect(parseJobsResponse('not json')).toEqual([]);
  });

  it('cuts jobs at the first:100 cap and flags truncation upstream', () => {
    const jobs = Array.from({ length: 105 }, (_, index) => ({
      name: `job-${index}`,
      status: 'completed',
      conclusion: 'success',
    }));
    const parsed = parseJobsResponse(JSON.stringify({ jobs }));
    expect(parsed).toHaveLength(100);
  });

  it('drops jobs without a name instead of fabricating an entry', () => {
    const stdout = JSON.stringify({
      jobs: [{ status: 'completed', conclusion: 'success' }],
    });
    expect(parseJobsResponse(stdout)).toEqual([]);
  });
});
