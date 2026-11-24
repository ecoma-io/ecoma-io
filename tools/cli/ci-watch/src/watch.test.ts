import { describe, expect, it } from 'vitest';

import { SnapshotError, type PrSnapshot } from './github.ts';
import type { CheckNode } from './rollup.ts';
import { runOnce, runWatch, type WatchArgs, type WatchDeps } from './watch.ts';

const check = (
  name: string,
  status: string,
  conclusion: string | null,
): CheckNode => ({
  name,
  status,
  conclusion,
});

/**
 * @returns PrSnapshot với các field mặc định OPEN/chưa merge.
 */
const snap = (
  headSha: string,
  checks: CheckNode[],
  over: Partial<PrSnapshot> = {},
): PrSnapshot => ({
  headSha,
  state: 'OPEN',
  mergedAt: null,
  mergeQueueState: null,
  checks,
  truncated: false,
  ...over,
});

/**
 * @returns WatchArgs đầy đủ.
 */
const args = (over: Partial<WatchArgs> = {}): WatchArgs => ({
  pr: 42,
  runMode: false,
  intervalSeconds: 20,
  timeoutSeconds: 1800,
  noChecksGraceSeconds: 120,
  once: false,
  ...over,
});

/**
 * Fake deps: fetch lần lượt qua danh sách snapshot (snapshot cuối lặp lại vô
 * hạn), đồng hồ tiến theo mỗi lần sleep; loop chạy hết mà không chờ thật.
 * @returns Deps giả, mảng lines tích luỹ output và bộ đếm số lần fetch.
 */
function fakeDeps(snapshots: PrSnapshot[]): {
  deps: WatchDeps;
  lines: string[];
  fetches: () => number;
} {
  const lines: string[] = [];
  let index = 0;
  let clock = 0;
  let fetchCount = 0;
  return {
    lines,
    fetches: () => fetchCount,
    deps: {
      fetchSnapshot: () => {
        const current = Math.min(index, snapshots.length - 1);
        index += 1;
        fetchCount += 1;
        const next = snapshots[current];
        if (next === undefined) throw new Error('fakeDeps needs >=1 snapshot');
        return next;
      },
      sleep: async (ms: number) => {
        clock += ms;
      },
      now: () => clock,
      print: (...printed: string[]) => {
        lines.push(...printed);
      },
      repoSlug: () => 'ecoma-io/ecoma',
    },
  };
}

describe('runWatch', () => {
  it('waits for checks to register, then polls to a CI_SUCCESS verdict', async () => {
    const { deps, lines } = fakeDeps([
      snap('aaaaaaaa2', []),
      snap('aaaaaaaa2', [
        check('ci/lint', 'COMPLETED', 'SUCCESS'),
        check('ci/test', 'IN_PROGRESS', null),
      ]),
      snap('aaaaaaaa2', [
        check('ci/lint', 'COMPLETED', 'SUCCESS'),
        check('ci/test', 'COMPLETED', 'SUCCESS'),
      ]),
    ]);
    const result = await runWatch(args(), deps);
    expect(result).toEqual({ exitCode: 0, verdict: 'CI_SUCCESS' });
    const text = lines.join('\n');
    expect(text).toContain('PHASE PRECONDITION');
    expect(text).toContain('PHASE POLLING');
    expect(text).toContain('VERDICT CI_SUCCESS');
    expect(text).toContain('EVIDENCE ci/lint|COMPLETED|SUCCESS');
    expect(text).toContain('authoritative-source=statusCheckRollup');
  });

  it('reports CI_FAIL with the failing check only after everything is terminal', async () => {
    const { deps, lines } = fakeDeps([
      snap('bbbbbbbb3', [
        check('ci/lint', 'COMPLETED', 'FAILURE'),
        check('ci/test', 'COMPLETED', 'SUCCESS'),
      ]),
    ]);
    const result = await runWatch(args(), deps);
    expect(result).toEqual({ exitCode: 1, verdict: 'CI_FAIL' });
    const text = lines.join('\n');
    expect(text).toContain('VERDICT CI_FAIL');
    expect(text).toContain('failed checks: ci/lint');
    expect(text).toContain('per failure MODE');
  });

  it('never reports CI_FAIL while a rerun keeps an old conclusion on a running check', async () => {
    // Kịch bản #511: bảng checks stale sau rerun; watcher cũ báo FAIL sai.
    const { deps, lines } = fakeDeps([
      snap('cccccccc4', [check('ci/test', 'IN_PROGRESS', 'FAILURE')]),
    ]);
    const result = await runWatch(args({ timeoutSeconds: 60 }), deps);
    expect(result).toEqual({ exitCode: 2, verdict: 'TIMEOUT' });
    const text = lines.join('\n');
    expect(text).not.toContain('VERDICT CI_FAIL');
    expect(text).toContain('rerun-in-progress checks=ci/test');
    expect(text).toContain('VERDICT TIMEOUT');
  });

  it('reports MERGED immediately even when checks are still running', async () => {
    const { deps, lines } = fakeDeps([
      snap('dddddddd5', [check('ci/test', 'IN_PROGRESS', null)], {
        mergedAt: '2026-12-02T10:00:00Z',
      }),
    ]);
    const result = await runWatch(args(), deps);
    expect(result).toEqual({ exitCode: 0, verdict: 'MERGED' });
    expect(lines.join('\n')).toContain('mergedAt=2026-12-02T10:00:00Z');
  });

  it('carries the merge-queue NOTE through to a terminal CI verdict', async () => {
    const { deps, lines } = fakeDeps([
      snap('dddddddd5', [check('ci/test', 'COMPLETED', 'SUCCESS')], {
        mergeQueueState: 'QUEUED',
      }),
    ]);
    const result = await runWatch(args(), deps);
    expect(result).toEqual({ exitCode: 0, verdict: 'CI_SUCCESS' });
    const text = lines.join('\n');
    expect(text).toContain('merge-queue state=QUEUED');
    expect(text).toContain('mergedAt remains the only');
  });

  it('discards old-head conclusions and restarts the precondition on a new push', async () => {
    const { deps, lines } = fakeDeps([
      snap('eeeeeeee6', [check('ci/test', 'IN_PROGRESS', null)]),
      snap('ffffffff7', []),
      snap('ffffffff7', [check('ci/test', 'COMPLETED', 'SUCCESS')]),
    ]);
    const result = await runWatch(args(), deps);
    expect(result).toEqual({ exitCode: 0, verdict: 'CI_SUCCESS' });
    const text = lines.join('\n');
    expect(text).toContain('HEAD_CHANGED old=eeeeeeee new=ffffffff');
    expect(text).toContain('PHASE PRECONDITION');
    expect(text).toContain('VERDICT CI_SUCCESS');
  });

  it('restarts the NO_CHECKS grace clock from the new push, not the original start', async () => {
    // Đồng hồ grace khởi tạo từ đầu phiên (t=0). Nếu đổi head không reset thì
    // NO_CHECKS bắn ở fetch #7 (t=120 tính từ đầu phiên); reset đúng đẩy mốc
    // sang t=20 → fetch #8 (t=140). Số lần fetch là dấu vết phân biệt.
    const { deps, lines, fetches } = fakeDeps([
      snap('eeeeeeee6', [check('ci/test', 'IN_PROGRESS', null)]),
      snap('ffffffff7', []),
    ]);
    const result = await runWatch(
      args({ intervalSeconds: 20, noChecksGraceSeconds: 120 }),
      deps,
    );
    expect(result).toEqual({ exitCode: 3, verdict: 'NO_CHECKS' });
    expect(lines.join('\n')).toContain(
      'HEAD_CHANGED old=eeeeeeee new=ffffffff',
    );
    expect(lines.join('\n')).toContain('after 120s');
    expect(fetches()).toBe(8);
  });

  it('declares NO_CHECKS after the grace window instead of reading empty as green', async () => {
    const { deps, lines } = fakeDeps([snap('aaaaaaaa2', [])]);
    const result = await runWatch(
      args({ intervalSeconds: 20, noChecksGraceSeconds: 120 }),
      deps,
    );
    expect(result).toEqual({ exitCode: 3, verdict: 'NO_CHECKS' });
    const text = lines.join('\n');
    expect(text).toContain('VERDICT NO_CHECKS');
    expect(text).toContain('NOT success');
  });

  it('turns an unauthenticated gh into an ERROR verdict that points at the device-login flow', async () => {
    const { deps, lines } = fakeDeps([]);
    deps.fetchSnapshot = () => {
      throw new SnapshotError(
        'gh: To get started with GitHub CLI, please run: gh auth login',
        true,
      );
    };
    const result = await runWatch(args(), deps);
    expect(result).toEqual({ exitCode: 4, verdict: 'ERROR' });
    const text = lines.join('\n');
    expect(text).toContain('gh-auth-device-login');
    expect(text).toContain('https://github.com/login/device');
  });
});

describe('runOnce', () => {
  it('returns NOT_TERMINAL for a mid-flight snapshot without inventing a verdict', () => {
    const { deps, lines } = fakeDeps([
      snap('aaaaaaaa2', [check('ci/test', 'IN_PROGRESS', null)]),
    ]);
    const result = runOnce(args({ once: true }), deps);
    expect(result).toEqual({ exitCode: 2, verdict: 'NOT_TERMINAL' });
    expect(lines.join('\n')).toContain('VERDICT NOT_TERMINAL');
  });

  it('returns CI_SUCCESS for a terminal snapshot in a single call', () => {
    const { deps, lines } = fakeDeps([
      snap('aaaaaaaa2', [check('ci/lint', 'COMPLETED', 'SUCCESS')]),
    ]);
    const result = runOnce(args(), deps);
    expect(result).toEqual({ exitCode: 0, verdict: 'CI_SUCCESS' });
    expect(lines.join('\n')).toContain('VERDICT CI_SUCCESS');
  });

  it('returns NO_CHECKS for an empty snapshot in once mode', () => {
    const { deps, lines } = fakeDeps([snap('aaaaaaaa2', [])]);
    const result = runOnce(args(), deps);
    expect(result).toEqual({ exitCode: 3, verdict: 'NO_CHECKS' });
    expect(lines.join('\n')).toContain('VERDICT NO_CHECKS');
  });

  it('puts CLOSED in the not-applicable exit group, not the failure group', () => {
    const { deps, lines } = fakeDeps([
      snap('aaaaaaaa2', [check('ci/test', 'COMPLETED', 'SUCCESS')], {
        state: 'CLOSED',
      }),
    ]);
    const result = runOnce(args(), deps);
    expect(result).toEqual({ exitCode: 3, verdict: 'CLOSED' });
    expect(lines.join('\n')).toContain('VERDICT CLOSED');
  });

  it('reports an auth failure as ERROR exit 4 with the device-login pointer in once mode', () => {
    const { deps, lines } = fakeDeps([snap('aaaaaaaa2', [])]);
    deps.fetchSnapshot = () => {
      throw new SnapshotError(
        'gh: To get started with GitHub CLI, please run: gh auth login',
        true,
      );
    };
    const result = runOnce(args({ once: true }), deps);
    expect(result).toEqual({ exitCode: 4, verdict: 'ERROR' });
    expect(lines.join('\n')).toContain('gh-auth-device-login');
  });

  it('falls back to repo=unknown in the header when repoSlug throws', () => {
    const { deps, lines } = fakeDeps([
      snap('aaaaaaaa2', [check('ci/lint', 'COMPLETED', 'SUCCESS')]),
    ]);
    deps.repoSlug = () => {
      throw new Error('gh repo view failed');
    };
    const result = runOnce(args(), deps);
    expect(result).toEqual({ exitCode: 0, verdict: 'CI_SUCCESS' });
    expect(lines.join('\n')).toContain('repo=unknown');
  });
});

describe('run-mode (workflow run target)', () => {
  const runArgs = (over: Partial<WatchArgs> = {}): WatchArgs =>
    args({ runMode: true, pr: 46988766675, ...over });

  it('waits for jobs to register, then polls to a CI_SUCCESS verdict keyed on jobs', async () => {
    const { deps, lines } = fakeDeps([
      snap('aaaaaaaa2', []),
      snap('aaaaaaaa2', [
        check('analysis', 'COMPLETED', 'SUCCESS'),
        check('conformance', 'IN_PROGRESS', null),
      ]),
      snap('aaaaaaaa2', [
        check('analysis', 'COMPLETED', 'SUCCESS'),
        check('conformance', 'COMPLETED', 'SUCCESS'),
      ]),
    ]);
    const result = await runWatch(runArgs(), deps);
    expect(result).toEqual({ exitCode: 0, verdict: 'CI_SUCCESS' });
    const text = lines.join('\n');
    expect(text).toContain('run=46988766675');
    expect(text).not.toContain('pr=');
    expect(text).toContain('PHASE PRECONDITION');
    expect(text).toContain('VERDICT CI_SUCCESS');
    expect(text).toContain('run on aaaaaaaa');
    expect(text).toContain('not a PR — force-push makes a newer run');
  });

  it('reports CI_FAIL with failing jobs and the run log pointer', async () => {
    const { deps, lines } = fakeDeps([
      snap('bbbbbbbb3', [
        check('analysis', 'COMPLETED', 'SUCCESS'),
        check('conformance', 'COMPLETED', 'FAILURE'),
      ]),
    ]);
    const result = await runWatch(runArgs(), deps);
    expect(result).toEqual({ exitCode: 1, verdict: 'CI_FAIL' });
    const text = lines.join('\n');
    expect(text).toContain('VERDICT CI_FAIL');
    expect(text).toContain('failed jobs: conformance');
    expect(text).toContain('gh run view 46988766675 --log-failed');
  });

  it('never consults mergedAt/CLOSED in run-mode — those fields do not exist there', async () => {
    const { deps, lines } = fakeDeps([
      snap('aaaaaaaa2', [check('conformance', 'COMPLETED', 'SUCCESS')], {
        mergedAt: '2026-12-02T10:00:00Z',
        state: 'CLOSED',
      }),
    ]);
    const result = await runWatch(runArgs(), deps);
    expect(result).toEqual({ exitCode: 0, verdict: 'CI_SUCCESS' });
    expect(lines.join('\n')).not.toContain('VERDICT MERGED');
  });

  it('stays NO_CHECKS after the grace window when no job ever registers', async () => {
    const { deps, lines } = fakeDeps([snap('aaaaaaaa2', [])]);
    const result = await runWatch(
      runArgs({ intervalSeconds: 20, noChecksGraceSeconds: 120 }),
      deps,
    );
    expect(result).toEqual({ exitCode: 3, verdict: 'NO_CHECKS' });
    expect(lines.join('\n')).toContain('VERDICT NO_CHECKS');
  });

  it('restarts the precondition when the run is superseded by a re-dispatch on a new head', async () => {
    const { deps, lines } = fakeDeps([
      snap('eeeeeeee6', [check('conformance', 'IN_PROGRESS', null)]),
      snap('ffffffff7', []),
      snap('ffffffff7', [check('conformance', 'COMPLETED', 'SUCCESS')]),
    ]);
    const result = await runWatch(runArgs(), deps);
    expect(result).toEqual({ exitCode: 0, verdict: 'CI_SUCCESS' });
    expect(lines.join('\n')).toContain(
      'HEAD_CHANGED old=eeeeeeee new=ffffffff',
    );
  });

  it('respects once mode at the run level', () => {
    const { deps, lines } = fakeDeps([
      snap('aaaaaaaa2', [check('conformance', 'IN_PROGRESS', null)]),
    ]);
    const result = runOnce(runArgs({ once: true }), deps);
    expect(result).toEqual({ exitCode: 2, verdict: 'NOT_TERMINAL' });
    expect(lines.join('\n')).toContain('VERDICT NOT_TERMINAL');
  });
});
