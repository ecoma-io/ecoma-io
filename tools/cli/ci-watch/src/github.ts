/**
 * Lớp IO với gh CLI: gọi GraphQL lấy snapshot rollup của PR.
 *
 * Cố tình mỏng: mọi parse/map đều đẩy vào hàm thuần có test. Query GraphQL
 * đổi kiểu gì thì phải test inline một lần trước khi tin (gh api graphql -f
 * query=...): query hỏng trả null và sinh verdict sai, một bẫy từng gây false
 * verdict thật.
 */

import { execFileSync } from 'node:child_process';

import type { CheckNode, RawRollupNode } from './rollup.ts';
import { normalizeRollupNode } from './rollup.ts';

export interface GhResult {
  ok: boolean;
  stdout: string;
  stderr: string;
}

export interface RunStatus {
  headSha: string;
  /** queued | in_progress | completed. */
  status: string;
  /** success | failure | ... | null khi chưa completed. */
  conclusion: string | null;
}

export interface PrSnapshot {
  /** Head SHA đầy đủ hiện tại của PR. */
  headSha: string;
  /** OPEN | CLOSED | MERGED. */
  state: string;
  /** ISO timestamp khi merge; null nếu chưa merge. */
  mergedAt: string | null;
  /** State entry merge-queue nếu PR đang trong queue; null khi ngoài queue. */
  mergeQueueState: string | null;
  checks: CheckNode[];
  /** Rollup chạm mốc first:100 nên có thể bị cắt. */
  truncated: boolean;
}

export class SnapshotError extends Error {
  /** true khi stderr khớp dấu hiệu chưa login; verdict ERROR sẽ trỏ sang skill device-login. */
  readonly authFailure: boolean;

  constructor(message: string, authFailure = false) {
    super(message);
    this.authFailure = authFailure;
  }
}

/**
 * GraphQL query lấy head/state/mergedAt + statusCheckRollup (authoritative source).
 *
 * Dùng statusCheckRollup chứ không bảng `gh pr checks`: bảng đó hiển thị FAIL
 * stale sau `gh run rerun --failed`, còn rollup cho status+conclusion thật của
 * từng check (CheckRun lẫn StatusContext).
 */
const ROLLUP_QUERY = `
query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      headRefOid
      state
      mergedAt
      mergeQueueEntry { state }
      statusCheckRollup {
        contexts(first: 100) {
          nodes {
            __typename
            ... on CheckRun { name status conclusion }
            ... on StatusContext { context state }
          }
        }
      }
    }
  }
}`;

const AUTH_FAILURE_SIGNATURES: ReadonlySet<string> = new Set([
  'To get started with GitHub CLI',
  'gh auth login',
  'authentication required',
]);

/* v8 ignore next -- wrapper execFileSync chỉ chạy được với gh thật (smoke test). */
export function runGh(args: string[]): GhResult {
  try {
    const stdout = execFileSync('gh', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 16 * 1024 * 1024,
    });
    return { ok: true, stdout, stderr: '' };
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string; status?: number };
    return {
      ok: false,
      stdout: err.stdout ?? '',
      stderr: err.stderr ?? String(error),
    };
  }
}

/* v8 ignore next -- wrapper gh repo view; authOrGhError đã test qua parse path. */
export function repoSlug(): string {
  const result = runGh(['repo', 'view', '--json', 'nameWithOwner']);
  if (!result.ok) {
    throw authOrGhError(result.stderr, 'gh repo view failed');
  }
  const parsed: unknown = JSON.parse(result.stdout);
  const slug = (parsed as { nameWithOwner?: unknown }).nameWithOwner;
  if (typeof slug !== 'string' || slug === '') {
    throw new SnapshotError('gh repo view returned no nameWithOwner');
  }
  return slug;
}

/* v8 ignore next -- cần gh thật đã login; phần parse đã test riêng. */
export function fetchSnapshot(pr: number, repo?: string): PrSnapshot {
  const slug = repo ?? repoSlug();
  const [owner, name] = slug.split('/');
  const result = runGh([
    'api',
    'graphql',
    '-f',
    `query=${ROLLUP_QUERY}`,
    '-f',
    `owner=${owner}`,
    '-f',
    `name=${name}`,
    '-F',
    `number=${pr}`,
  ]);
  if (!result.ok) {
    throw authOrGhError(result.stderr, 'gh api graphql failed');
  }
  return parseSnapshotResponse(result.stdout, pr);
}

/**
 * Parse response GraphQL thành snapshot.
 * @param stdout - stdout của `gh api graphql` (JSON).
 * @param pr - Số PR, chỉ dùng cho thông báo lỗi.
 * @returns Snapshot đã chuẩn hoá.
 * @throws SnapshotError khi JSON hỏng, repository/pullRequest null, hoặc field thiếu.
 */
export function parseSnapshotResponse(stdout: string, pr: number): PrSnapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new SnapshotError(
      `gh api graphql returned invalid JSON for pr=${pr}`,
    );
  }
  const pullRequest = (
    parsed as {
      data?: {
        repository?: { pullRequest?: Record<string, unknown> | null } | null;
      };
    }
  ).data?.repository?.pullRequest;
  if (pullRequest === null || pullRequest === undefined) {
    throw new SnapshotError(`pull request #${pr} not found`);
  }
  const headSha = pullRequest.headRefOid;
  const state = pullRequest.state;
  if (typeof headSha !== 'string' || typeof state !== 'string') {
    throw new SnapshotError(
      `GraphQL response missing headRefOid/state for pr=${pr}`,
    );
  }
  const rollup = pullRequest.statusCheckRollup as
    { contexts?: { nodes?: unknown } | null } | null | undefined;
  const rawNodes = Array.isArray(rollup?.contexts?.nodes)
    ? rollup.contexts.nodes
    : [];
  const checks: CheckNode[] = [];
  for (const raw of rawNodes as RawRollupNode[]) {
    const normalized = normalizeRollupNode(raw);
    if (normalized !== null) checks.push(normalized);
  }
  const mergedAt = pullRequest.mergedAt;
  const mergeQueueEntry = pullRequest.mergeQueueEntry as
    { state?: unknown } | null | undefined;
  return {
    headSha,
    state,
    mergedAt: typeof mergedAt === 'string' ? mergedAt : null,
    mergeQueueState:
      mergeQueueEntry && typeof mergeQueueEntry.state === 'string'
        ? mergeQueueEntry.state
        : null,
    checks,
    truncated: rawNodes.length >= 100,
  };
}

/**
 * Lấy snapshot của một workflow run theo run id (REST actions API): nguồn cho
 * chế độ run khi CI được trigger bởi push thẳng main/workflow_dispatch, tức
 * KHÔNG có PR nào để lấy statusCheckRollup. Jobs được map về cùng CheckNode
 * shape để tái dùng nguyên state machine classifyRollup.
 * @param runId - Id của workflow run (9-10 chữ số từ gh run list).
 * @param repo - Slug owner/name tuỳ chọn.
 * @returns Snapshot đã chuẩn hoá (run-mode: mergedAt luôn null, state luôn OPEN).
 * @throws SnapshotError khi gh lỗi, chưa login, hoặc run không tồn tại.
 */
/* v8 ignore next -- cần gh thật; phần parse đã test riêng. */
export function fetchRunSnapshot(runId: number, repo?: string): PrSnapshot {
  const snapshot = fetchRunSnapshotJobs(runId, repo);
  return snapshot;
}

/** Số jobs tối đa lấy về, mô phỏng mốc first:100 của rollup GraphQL. */
const JOBS_FIRST = 100;

/* v8 ignore next -- cần gh thật; phần parse đã test riêng. */
export function fetchRunSnapshotJobs(runId: number, repo?: string): PrSnapshot {
  const slug = repo ?? repoSlug();
  const result = runGh(['api', `repos/${slug}/actions/runs/${runId}`]);
  if (!result.ok) {
    throw authOrGhError(result.stderr, 'gh api actions run failed');
  }
  const snapshot = parseRunResponse(result.stdout, runId);
  const jobsResult = runGh([
    'api',
    `repos/${slug}/actions/runs/${runId}/jobs?per_page=100`,
  ]);
  if (!jobsResult.ok) {
    throw authOrGhError(jobsResult.stderr, 'gh api actions jobs failed');
  }
  snapshot.checks = parseJobsResponse(jobsResult.stdout);
  snapshot.truncated = snapshot.checks.length >= JOBS_FIRST;
  return snapshot;
}

/**
 * Parse response REST của một run thành snapshot.
 *
 * Đặc thù REST: run-level status có thể là 'completed' trong khi job còn
 * 'in_progress' (GitHub eventual consistency); verdict phải đánh giá qua jobs,
 * không qua run status.
 * @param stdout - stdout của `gh api repos/.../actions/runs/<id>` (JSON).
 * @param runId - Id run, chỉ dùng cho thông báo lỗi.
 * @returns Snapshot đã chuẩn hoá.
 * @throws SnapshotError khi JSON hỏng, run null hoặc field thiếu.
 */
export function parseRunResponse(stdout: string, runId: number): PrSnapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new SnapshotError(
      `gh api actions returned invalid JSON for run=${runId}`,
    );
  }
  const run = parsed as
    | { head_sha?: unknown; status?: unknown; jobs_url?: unknown }
    | null
    | undefined;
  if (run === null || run === undefined) {
    throw new SnapshotError(`workflow run ${runId} not found`);
  }
  const headSha = run.head_sha;
  const status = run.status;
  if (typeof headSha !== 'string' || typeof status !== 'string') {
    throw new SnapshotError(
      `REST response missing head_sha/status for run=${runId}`,
    );
  }
  if (typeof run.jobs_url !== 'string') {
    throw new SnapshotError(`REST response missing jobs_url for run=${runId}`);
  }
  return {
    headSha,
    state: 'OPEN',
    mergedAt: null,
    mergeQueueState: null,
    checks: [],
    truncated: false,
  };
}

/**
 * Parse jobs của run thành CheckNode[].
 * @param stdout - stdout của jobs endpoint (JSON, có mảng `jobs`).
 * @returns CheckNode[] đã chuẩn hoá.
 */
export function parseJobsResponse(stdout: string): CheckNode[] {
  let parsed: { jobs?: unknown } | null;
  try {
    parsed = JSON.parse(stdout) as { jobs?: unknown } | null;
  } catch {
    return [];
  }
  const jobs = Array.isArray(parsed?.jobs) ? parsed.jobs : [];
  const checks: CheckNode[] = [];
  for (const raw of jobs as RawRollupNode[]) {
    const name = raw.name;
    if (typeof name !== 'string' || name === '') continue;
    const conclusion =
      typeof raw.conclusion === 'string' ? raw.conclusion.toUpperCase() : null;
    const status =
      typeof raw.status === 'string' ? raw.status.toUpperCase() : 'PENDING';
    checks.push({ name, status, conclusion });
  }
  return checks.slice(0, JOBS_FIRST);
}

function authOrGhError(stderr: string, fallback: string): SnapshotError {
  const authFailure = [...AUTH_FAILURE_SIGNATURES].some((signature) =>
    stderr.includes(signature),
  );
  return new SnapshotError(
    stderr.trim() === '' ? fallback : stderr.trim(),
    authFailure,
  );
}
