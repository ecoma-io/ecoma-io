/**
 * Toàn bộ output mà agent đọc, "hợp đồng" của CLI này.
 *
 * Mỗi dòng có nhãn ổn định (PHASE/STATE/NOTE/VERDICT/EVIDENCE/WHY/NEXT) và phần
 * `why`/`next` luôn dạy đúng bản chất của bẫy tương ứng thay vì chỉ báo trạng
 * thái. Verdict chỉ phát ra khi tự script tự tin; agent được yêu cầu tin WHY ở
 * đây thay vì tự suy luận từ bảng `gh pr checks`.
 */

import type { CheckNode, RollupVerdict } from './rollup.ts';

/** Tên verdict mà CLI phát ra; cặp với exit code trong watch-command. */
export type WatchVerdictName =
  | 'CI_SUCCESS'
  | 'CI_FAIL'
  | 'MERGED'
  | 'CLOSED'
  | 'NO_CHECKS'
  | 'TIMEOUT'
  | 'NOT_TERMINAL'
  | 'ERROR';

export interface WatchHeaderInfo {
  mode: 'watch' | 'once';
  pr: number;
  /** true khi target là workflow run id thay vì PR number. */
  runMode: boolean;
  head: string;
  repo: string;
  intervalSeconds: number;
  timeoutSeconds: number;
}

export function renderHeader(info: WatchHeaderInfo): string[] {
  const target = info.runMode ? `run=${info.pr}` : `pr=${info.pr}`;
  return [
    `CI-WATCH mode=${info.mode} ${target} head=${short(info.head)} repo=${info.repo} interval=${info.intervalSeconds}s timeout=${info.timeoutSeconds}s`,
  ];
}

export function renderPreconditionPhase(head: string): string {
  return `PHASE PRECONDITION head=${short(head)} why="0 check-runs registered yet — fresh heads can show 0 checks for a minute or more; an empty result is NOT 'all green'"`;
}

export function renderPollingPhase(
  verdict: RollupVerdict,
  head: string,
): string {
  return `PHASE POLLING head=${short(head)} total=${verdict.total} why="checks registered; waiting for every check to reach a final state"`;
}

export function renderHeadChanged(oldHead: string, newHead: string): string {
  return `HEAD_CHANGED old=${short(oldHead)} new=${short(newHead)} why="a new push was detected — conclusions from the old head are discarded and the checks-registered precondition restarts"`;
}

/**
 * Một dòng snapshot đếm số; in khi trạng thái thay đổi để log gọn mà còn đủ evidence.
 * @returns Dòng STATE.
 */
export function renderState(verdict: RollupVerdict): string {
  return `STATE total=${verdict.total} active=${verdict.active.length} failing=${verdict.failing.length} rerunning=${verdict.rerunning.length} ambiguous=${verdict.ambiguous.length}`;
}

export function renderRerunningNote(names: string[]): string {
  return `NOTE rerun-in-progress checks=${names.join(',')} why="these checks are RUNNING while still carrying an old conclusion — the old conclusion is STALE (this is what a rerun looks like); the gh pr checks table shows the same stale FAIL"`;
}

export function renderTruncatedNote(): string {
  return `NOTE rollup-truncated why="statusCheckRollup reached the first:100 cap — the counts and verdicts here may be missing checks beyond the first page"`;
}

/**
 * Evidence dạng `name|status|conclusion`; chỉ status thuần, mỗi check một dòng.
 *
 * Format cố định để agent grep được `^(...)\|` thay vì phải đoán từ bảng
 * tên-mixed; chính là kiểu extraction mà memory của repo khuyến nghị.
 * @param checks - Danh sách check đã chuẩn hoá.
 * @returns Các dòng evidence, bảo toàn thứ tự input.
 */
export function renderEvidence(checks: CheckNode[]): string[] {
  return checks.map(
    (check) =>
      `EVIDENCE ${check.name}|${check.status}|${check.conclusion ?? 'null'}`,
  );
}

export interface VerdictBlockOptions {
  verdict: WatchVerdictName;
  why: string;
  evidence?: CheckNode[];
  notes?: string[];
  next?: string;
}

export function renderVerdictBlock(options: VerdictBlockOptions): string[] {
  const lines = [`VERDICT ${options.verdict}`];
  if (options.evidence && options.evidence.length > 0) {
    lines.push(...renderEvidence(options.evidence));
  }
  lines.push(`WHY ${options.why}`);
  lines.push(...(options.notes ?? []));
  if (options.next !== undefined) lines.push(`NEXT ${options.next}`);
  return lines;
}

export function authoritativeSourceNote(): string {
  return `NOTE authoritative-source=statusCheckRollup(GraphQL) why="this verdict comes from per-check status+conclusion via GraphQL; the gh pr checks table can show a stale FAIL after gh run rerun --failed — do not re-derive the verdict from that table"`;
}

function mergeQueueNote(state: string): string {
  return `NOTE merge-queue state=${state} why="the PR is in the merge queue — this rollup gates the PR head only; the queue builds a temporary commit and may still fail or evict the PR, so mergedAt remains the only terminal success signal"`;
}

function advisoryChecksNote(): string {
  return `NOTE advisory-checks-included why="counts include advisory (non-required) checks; branch mergeability is decided by required checks and branch protection, which are separate gates"`;
}

export function verdictCiSuccess(
  verdict: RollupVerdict,
  checks: CheckNode[],
  mergeQueueState: string | null = null,
): string[] {
  const nothingVerified = verdict.passed === 0;
  return renderVerdictBlock({
    verdict: 'CI_SUCCESS',
    evidence: checks,
    why: nothingVerified
      ? `all ${verdict.total} checks reached a final state with nothing failing — but 0 checks actually ran (SKIPPED/NEUTRAL, e.g. path-filtered CI): nothing was verified, so treat this as "no signal", not "green"`
      : `all ${verdict.total} checks reached a final state and none is queued/in_progress/pending; no failing conclusions — this is a terminal pass`,
    notes: [
      authoritativeSourceNote(),
      ...(nothingVerified ? [advisoryChecksNote()] : []),
      ...(mergeQueueState !== null ? [mergeQueueNote(mergeQueueState)] : []),
    ],
    next: nothingVerified
      ? 'do not claim the PR is verified; check which paths the workflows filter on before proceeding'
      : 'safe to proceed (merge queue will still apply its own gate)',
  });
}

export function verdictCiFail(
  verdict: RollupVerdict,
  checks: CheckNode[],
  head: string,
  mergeQueueState: string | null = null,
): string[] {
  const failureParts = [`failed checks: ${verdict.failing.join(', ')}`];
  if (verdict.cancelled.length > 0) {
    failureParts.push(
      `CANCELLED (usually a sibling's fail-fast, not its own bug): ${verdict.cancelled.join(', ')}`,
    );
  }
  return renderVerdictBlock({
    verdict: 'CI_FAIL',
    evidence: checks,
    why: `terminal because every check has a final state and none is queued/in_progress/pending; ${failureParts.join('; ')}`,
    notes: [
      authoritativeSourceNote(),
      advisoryChecksNote(),
      ...(mergeQueueState !== null ? [mergeQueueNote(mergeQueueState)] : []),
    ],
    next: `classify the failure by log signature BEFORE rerunning (read the cause chain, not the top-level assertion; one rerun is allowed per failure MODE, not per run) — locate runs with: gh run list --commit ${short(head)}`,
  });
}

export function verdictRunCompleted(
  verdict: RollupVerdict,
  checks: CheckNode[],
  head: string,
): string[] {
  const nothingVerified = verdict.passed === 0;
  return renderVerdictBlock({
    verdict: 'CI_SUCCESS',
    evidence: checks,
    why: nothingVerified
      ? `run on ${short(head)} finished with all ${verdict.total} jobs skipped/neutral (path-filtered): nothing was verified, so treat this as "no signal", not "green"`
      : `workflow run on ${short(head)} finished: all ${verdict.total} jobs reached a final state, none failing — terminal pass at the run level (no merge gate is implied: push runs have no PR)`,
    notes: [authoritativeSourceNote()],
    next: nothingVerified
      ? 'do not claim the commit is verified; check which paths the workflows filter on'
      : 'safe to proceed; the run is tied to a head SHA, not a PR — force-push makes a newer run the one to watch',
  });
}

export function verdictRunFailed(
  verdict: RollupVerdict,
  checks: CheckNode[],
  head: string,
  runId: number,
): string[] {
  const failureParts = [`failed jobs: ${verdict.failing.join(', ')}`];
  if (verdict.cancelled.length > 0) {
    failureParts.push(
      `CANCELLED (usually a sibling's fail-fast, not its own bug): ${verdict.cancelled.join(', ')}`,
    );
  }
  return renderVerdictBlock({
    verdict: 'CI_FAIL',
    evidence: checks,
    why: `terminal because every job has a final state and none is queued/in_progress/pending; ${failureParts.join('; ')}`,
    notes: [authoritativeSourceNote()],
    next: `classify the failure by log signature BEFORE rerunning (read the cause chain, not the top-level assertion; one rerun is allowed per failure MODE, not per run) — logs: gh run view ${runId} --log-failed; runs for this commit: gh run list --commit ${short(head)}`,
  });
}

export function verdictMerged(mergedAt: string): string[] {
  return renderVerdictBlock({
    verdict: 'MERGED',
    why: `mergedAt=${mergedAt} is non-null — the authoritative merge signal; a disappearing mergeQueueEntry is NOT one (it clears on both an in-flight merge and an eviction)`,
    notes: [authoritativeSourceNote()],
    next: 'the PR is merged; merge-queue follow-ups (adjudication of unresolved review threads) are manual',
  });
}

export function verdictClosed(): string[] {
  return renderVerdictBlock({
    verdict: 'CLOSED',
    why: 'the pull request state is CLOSED without a mergedAt timestamp — CI results no longer matter for this head',
    next: 'no further watching makes sense; reopen or a new PR is required',
  });
}

export function verdictNoChecks(
  elapsedSeconds: number,
  head: string,
): string[] {
  return renderVerdictBlock({
    verdict: 'NO_CHECKS',
    why: `0 check-runs registered on head ${short(head)} after ${elapsedSeconds}s — this branch may have no triggered workflows or no required checks; absence of checks is NOT success`,
    next: `verify the head SHA actually pushed (git rev-parse HEAD vs ${short(head)}) and that workflows are not path-filtered; do not treat this PR as green`,
  });
}

export function verdictTimeout(
  verdict: RollupVerdict,
  timeoutSeconds: number,
): string[] {
  return renderVerdictBlock({
    verdict: 'TIMEOUT',
    why: `not terminal after ${timeoutSeconds}s — ${verdict.active.length} check(s) still active (${verdict.active.join(', ')}), no verdict can be made`,
    notes:
      verdict.rerunning.length > 0
        ? [renderRerunningNote(verdict.rerunning)]
        : [],
    next: 'rerun this command to resume watching — a CI_FAIL never has to be guessed from partial data',
  });
}

export function verdictNotTerminal(verdict: RollupVerdict): string[] {
  return renderVerdictBlock({
    verdict: 'NOT_TERMINAL',
    why: `single snapshot: ${verdict.active.length} check(s) still active (${verdict.active.join(', ')}) — a verdict requires every check to have a final state`,
    notes:
      verdict.rerunning.length > 0
        ? [renderRerunningNote(verdict.rerunning)]
        : [],
    next: 'poll again (run without --once) or come back later; do not read the old conclusions of active checks as verdicts',
  });
}

export function verdictError(stderr: string, authFailure: boolean): string[] {
  if (authFailure) {
    return renderVerdictBlock({
      verdict: 'ERROR',
      why: 'gh CLI is not authenticated — GitHub API calls cannot be made',
      next: 'run the gh-auth-device-login skill flow (gh auth login --web behind a pseudo-TTY, read the one-time code and https://github.com/login/device from its output, give both to the user, then poll gh auth status); never read or echo the token',
    });
  }
  return renderVerdictBlock({
    verdict: 'ERROR',
    why: `gh API call failed: ${trimStderr(stderr)}`,
    next: 'inspect with: gh auth status; if the GraphQL query itself changed, test it inline once (gh api graphql -f query=...) before embedding — a malformed query returns null and fabricates verdicts',
  });
}

function short(sha: string): string {
  return sha.slice(0, 8);
}

function trimStderr(stderr: string): string {
  const firstLine = stderr.trim().split('\n')[0] ?? '';
  return firstLine.length > 300 ? `${firstLine.slice(0, 300)}…` : firstLine;
}
