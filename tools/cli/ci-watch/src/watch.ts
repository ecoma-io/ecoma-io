/**
 * Engine vòng lặp watch, điều khiển máy trạng thái:
 *
 * precondition (chờ check đăng ký trên head hiện tại) → poll tới terminal →
 * verdict. Mọi IO và thời gian được inject qua WatchDeps nên loop test được
 * xác định 100%. Mọi verdict đều đi kèm WHY/NOTE dạy bẫy từ render.ts; agent
 * đọc output là hiểu bản chất, không phải tự suy luận.
 */

import { SnapshotError, type PrSnapshot } from './github.ts';
import {
  renderHeadChanged,
  renderHeader,
  renderPollingPhase,
  renderPreconditionPhase,
  renderRerunningNote,
  renderState,
  renderTruncatedNote,
  verdictCiFail,
  verdictCiSuccess,
  verdictClosed,
  verdictError,
  verdictMerged,
  verdictNoChecks,
  verdictNotTerminal,
  verdictRunCompleted,
  verdictRunFailed,
  verdictTimeout,
  type WatchVerdictName,
} from './render.ts';
import {
  classifyRollup,
  type CheckNode,
  type RollupVerdict,
} from './rollup.ts';

/** Args CLI của lệnh watch (đã coerce xong). */
export interface WatchArgs {
  /** Số PR (pr-mode) hoặc id workflow run (run-mode). */
  pr: number;
  /** true khi target là workflow run id thay vì PR number. */
  runMode: boolean;
  repo?: string;
  intervalSeconds: number;
  timeoutSeconds: number;
  noChecksGraceSeconds: number;
  once: boolean;
}

export interface WatchDeps {
  /** Lấy một snapshot; throw SnapshotError khi gh lỗi. */
  fetchSnapshot(pr: number, repo?: string): PrSnapshot;
  sleep(ms: number): Promise<void>;
  now(): number;
  print(...lines: string[]): void;
  repoSlug(): string;
}

export interface WatchResult {
  exitCode: number;
  verdict: WatchVerdictName;
}

/**
 * Map verdict → exit code hợp đồng: 0 xanh/merged (đáng hành động tiếp), 1 đỏ
 * (có việc phải làm), 2 chưa kết luận (chờ thêm), 3 không áp dụng
 * (NO_CHECKS/CLOSED: CI không còn là câu hỏi), 4 lỗi tooling.
 */
const EXIT_CODES: Readonly<Record<WatchVerdictName, number>> = {
  CI_SUCCESS: 0,
  MERGED: 0,
  CI_FAIL: 1,
  TIMEOUT: 2,
  NOT_TERMINAL: 2,
  NO_CHECKS: 3,
  CLOSED: 3,
  ERROR: 4,
};

export function runOnce(args: WatchArgs, deps: WatchDeps): WatchResult {
  let snapshot: PrSnapshot;
  try {
    snapshot = deps.fetchSnapshot(args.pr, args.repo);
  } catch (error) {
    return errorToVerdict(error, deps);
  }
  const verdict = classifyRollup(snapshot.checks);
  deps.print(
    ...renderHeader({
      mode: 'once',
      pr: args.pr,
      runMode: args.runMode,
      head: snapshot.headSha,
      repo: args.repo ?? currentRepoSlug(deps),
      intervalSeconds: args.intervalSeconds,
      timeoutSeconds: args.timeoutSeconds,
    }),
  );
  if (snapshot.truncated) deps.print(renderTruncatedNote());

  if (!args.runMode) {
    if (snapshot.mergedAt !== null) {
      deps.print(...verdictMerged(snapshot.mergedAt));
      return finish('MERGED');
    }
    if (snapshot.state === 'CLOSED') {
      deps.print(...verdictClosed());
      return finish('CLOSED');
    }
  }
  if (verdict.total === 0) {
    deps.print(...verdictNoChecks(0, snapshot.headSha));
    return finish('NO_CHECKS');
  }
  if (verdict.terminal) {
    deps.print(
      ...terminalVerdictLines(
        verdict,
        snapshot.checks,
        snapshot.headSha,
        snapshot.mergeQueueState,
        args.runMode,
        args.pr,
      ),
    );
    return finish(verdict.failed ? 'CI_FAIL' : 'CI_SUCCESS');
  }
  deps.print(...verdictNotTerminal(verdict));
  return finish('NOT_TERMINAL');
}

export async function runWatch(
  args: WatchArgs,
  deps: WatchDeps,
): Promise<WatchResult> {
  const startedAt = deps.now();
  let head: string | null = null;
  let preconditionSince = startedAt;
  let preconditionAnnounced = false;
  let pollingAnnounced = false;
  let lastStateLine: string | null = null;
  let announcedRerun: string[] | null = null;
  let truncatedAnnounced = false;
  let headerPrinted = false;

  try {
    for (;;) {
      const snapshot = deps.fetchSnapshot(args.pr, args.repo);
      if (!headerPrinted) {
        deps.print(
          ...renderHeader({
            mode: 'watch',
            pr: args.pr,
            runMode: args.runMode,
            head: snapshot.headSha,
            repo: args.repo ?? currentRepoSlug(deps),
            intervalSeconds: args.intervalSeconds,
            timeoutSeconds: args.timeoutSeconds,
          }),
        );
        headerPrinted = true;
      }

      // mergedAt phải được kiểm tra TRƯỚC mọi verdict CI: entry của merge
      // queue biến mất cả khi đang merge lẫn khi bị evict, chỉ mergedAt mới
      // phân biệt được. Run-mode không có mergedAt/CLOSED nên skip hẳn.
      if (!args.runMode) {
        if (snapshot.mergedAt !== null) {
          deps.print(...verdictMerged(snapshot.mergedAt));
          return finish('MERGED');
        }
        if (snapshot.state === 'CLOSED') {
          deps.print(...verdictClosed());
          return finish('CLOSED');
        }
      }
      if (head === null) {
        head = snapshot.headSha;
      } else if (snapshot.headSha !== head) {
        deps.print(renderHeadChanged(head, snapshot.headSha));
        head = snapshot.headSha;
        preconditionSince = deps.now();
        preconditionAnnounced = false;
        pollingAnnounced = false;
        lastStateLine = null;
      }

      if (snapshot.truncated && !truncatedAnnounced) {
        deps.print(renderTruncatedNote());
        truncatedAnnounced = true;
      }
      const verdict = classifyRollup(snapshot.checks);

      if (verdict.total === 0) {
        const elapsedSeconds = Math.round(
          (deps.now() - preconditionSince) / 1000,
        );
        if (!preconditionAnnounced) {
          deps.print(renderPreconditionPhase(head));
          preconditionAnnounced = true;
        }
        if (elapsedSeconds >= args.noChecksGraceSeconds) {
          deps.print(...verdictNoChecks(elapsedSeconds, head));
          return finish('NO_CHECKS');
        }
        await deps.sleep(args.intervalSeconds * 1000);
        continue;
      }

      if (!pollingAnnounced) {
        deps.print(renderPollingPhase(verdict, head));
        pollingAnnounced = true;
      }

      if (verdict.terminal) {
        deps.print(
          ...terminalVerdictLines(
            verdict,
            snapshot.checks,
            head,
            snapshot.mergeQueueState,
            args.runMode,
            args.pr,
          ),
        );
        return finish(verdict.failed ? 'CI_FAIL' : 'CI_SUCCESS');
      }

      if (
        verdict.rerunning.length > 0 &&
        changedRerun(verdict, announcedRerun)
      ) {
        deps.print(renderRerunningNote(verdict.rerunning));
        announcedRerun = verdict.rerunning;
      }

      const stateLine = renderState(verdict);
      if (stateLine !== lastStateLine) {
        deps.print(stateLine);
        lastStateLine = stateLine;
      }

      if (deps.now() - startedAt >= args.timeoutSeconds * 1000) {
        deps.print(...verdictTimeout(verdict, args.timeoutSeconds));
        return finish('TIMEOUT');
      }
      await deps.sleep(args.intervalSeconds * 1000);
    }
  } catch (error) {
    return errorToVerdict(error, deps);
  }
}

function terminalVerdictLines(
  verdict: RollupVerdict,
  checks: CheckNode[],
  head: string,
  mergeQueueState: string | null,
  runMode: boolean,
  runId: number,
): string[] {
  if (runMode) {
    return verdict.failed
      ? verdictRunFailed(verdict, checks, head, runId)
      : verdictRunCompleted(verdict, checks, head);
  }
  return verdict.failed
    ? verdictCiFail(verdict, checks, head, mergeQueueState)
    : verdictCiSuccess(verdict, checks, mergeQueueState);
}

function changedRerun(
  verdict: RollupVerdict,
  announced: string[] | null,
): boolean {
  if (announced === null) return true;
  return announced.join(',') !== verdict.rerunning.join(',');
}

function errorToVerdict(error: unknown, deps: WatchDeps): WatchResult {
  const lines =
    error instanceof SnapshotError
      ? verdictError(error.message, error.authFailure)
      : verdictError(String(error), false);
  deps.print(...lines);
  return finish('ERROR');
}

function finish(verdict: WatchVerdictName): WatchResult {
  return { exitCode: EXIT_CODES[verdict], verdict };
}

function currentRepoSlug(deps: WatchDeps): string {
  try {
    return deps.repoSlug();
  } catch {
    return 'unknown';
  }
}
