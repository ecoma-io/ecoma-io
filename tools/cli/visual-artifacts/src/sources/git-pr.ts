import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

import { errorMessage, gitEnv, run } from '@workspace/process';

import { canonicalize, fingerprint } from '../domain/canonical';
import {
  WALK_FOCUS_DOWNGRADED,
  WALK_GIT_GH_DIVERGENCE,
  WALK_PAYLOAD_OVERSIZE,
} from '../domain/codes';
import { ArtifactError } from '../domain/errors';
import type {
  AdapterContext,
  AdapterOutput,
  Finding,
  SourceAdapter,
  SourceRef,
} from '../domain/types';
import {
  parseInterpretationFile,
  prWalkthroughArtifactType,
  type InterpretationFile,
  type PrWalkthroughPayload,
  type WalkBudget,
  type WalkCommitRow,
  type WalkFileRow,
  type WalkFocusFile,
  type WalkGh,
  type WalkGhCheck,
  type WalkGhComment,
  type WalkGhPr,
  type WalkGhReview,
  type WalkHunk,
  type WalkHunkLine,
  type WalkInterpretation,
  type WalkPr,
  type WalkProvenance,
  type WalkFacts,
} from '../domain/types/pr-walkthrough';
import { SUPPORTED_SCHEMA_VERSION } from '../domain/versions';
import {
  parseUnifiedDiff,
  type DiffLine,
  type FileDiff,
} from './git-diff-parse';

export const PAYLOAD_BYTES_CAP = 768 * 1024;

const PAYLOAD_CAP_ENV = 'VA_WALK_MAX_PAYLOAD_BYTES';
const GIT_TIMEOUT_MS = 30_000;
const GH_TIMEOUT_MS = 20_000;
const GIT_MAX_BUFFER_BYTES = 16 * 1024 * 1024;
const GH_MAX_BUFFER_BYTES = 4 * 1024 * 1024;
const MAX_FOCUS_FILES = 20;
const DEFAULT_FOCUS_COUNT = 12;
const MAX_HUNKS_PER_FILE = 40;
const MAX_LINES_PER_HUNK = 400;
const MAX_LINE_CHARS = 500;
const MAX_FOCUS_FILE_BYTES = 16 * 1024;
const MAX_FOCUS_TOTAL_BYTES = 256 * 1024;
const MAX_FILE_ROWS = 3000;
const MAX_COMMIT_ROWS = 400;
const MAX_REVIEW_ROWS = 200;
const MAX_COMMENT_ROWS = 300;
const MAX_CHECK_ROWS = 100;
const MAX_AUTHOR_CHARS = 100;
const MAX_SUBJECT_CHARS = 200;
const MAX_BODY_CHARS = 600;
const MAX_REVIEW_BODY_CHARS = 600;
const MAX_COMMENT_BODY_CHARS = 800;
const MAX_NOTE_CHARS = 300;
const MAX_COLLECTION_NOTES = 12;
const MAX_TRUNCATED_SECTIONS = 20;
const GIT_LOG_FORMAT = '%H%x1f%an%x1f%aI%x1f%ct%x1f%s%x1f%b%x1e';
const GH_VIEW_FIELDS =
  'number,title,url,author,state,isDraft,baseRefName,headRefName,reviewDecision,baseRefOid,headRefOid,reviews,comments';
const OID_PATTERN = /^[0-9a-f]{40}([0-9a-f]{24})?$/u;
const REPOSITORY_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u;
const UNIT_SEPARATOR = '\u001f';
const RECORD_SEPARATOR = '\u001e';

type WalkFileStatus = WalkFileRow['status'];

const STATUS_BY_LETTER: Record<string, WalkFileStatus> = {
  A: 'added',
  C: 'added',
  D: 'deleted',
  M: 'modified',
  R: 'renamed',
  T: 'typechange',
};

const REVIEW_STATES = new Set([
  'APPROVED',
  'CHANGES_REQUESTED',
  'COMMENTED',
  'DISMISSED',
  'PENDING',
]);

const CHECK_BUCKETS = new Set([
  'pass',
  'fail',
  'pending',
  'skipping',
  'cancel',
]);

const VERIFIED_DIFF: WalkProvenance = { kind: 'verified', method: 'git-diff' };
const VERIFIED_LOG: WalkProvenance = { kind: 'verified', method: 'git-log' };
const VERIFIED_GH: WalkProvenance = { kind: 'verified', method: 'gh-api' };
const DERIVED_DIFF_PARSE: WalkProvenance = {
  kind: 'derived',
  method: 'diff-parse',
};
const AUTHORED: WalkProvenance = {
  kind: 'authored',
  method: 'agent-reasoning',
};

interface ChangeEntry {
  readonly status: WalkFileStatus;
  readonly path: string;
  readonly old_path?: string;
  readonly similarity?: number;
}

interface NumstatEntry {
  readonly path: string;
  readonly old_path?: string;
  readonly additions: number;
  readonly deletions: number;
  readonly binary: boolean;
}

interface ParsedCommit {
  readonly oid: string;
  readonly author: string;
  readonly authoredAt: string;
  readonly epoch: number;
  readonly subject: string;
  readonly body: string;
}

interface GhViewRecord {
  number?: unknown;
  title?: unknown;
  url?: unknown;
  author?: unknown;
  state?: unknown;
  isDraft?: unknown;
  baseRefName?: unknown;
  headRefName?: unknown;
  reviewDecision?: unknown;
  baseRefOid?: unknown;
  headRefOid?: unknown;
  reviews?: unknown;
  comments?: unknown;
}

interface GhCheckRecord {
  name?: unknown;
  bucket?: unknown;
  workflow?: unknown;
}

interface GhOutcome {
  readonly gh: WalkGh;
  readonly notes: readonly string[];
  readonly findings: readonly Finding[];
}

interface FocusSelection {
  readonly paths: readonly string[];
  readonly mode: 'requests' | 'default';
}

function byteLengthOf(value: unknown): number {
  return Buffer.byteLength(canonicalize(value), 'utf8');
}

function clip(value: string, max: number): string {
  const normalized = value.replaceAll('\r\n', '\n').trim();
  if (normalized.length <= max) {
    return normalized;
  }
  return `${normalized.slice(0, max - 3)}...`;
}

function clipLine(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 3)}...`;
}

function firstLineOf(value: string): string {
  return value.trim().split('\n')[0] ?? '';
}

function stringOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function loginOf(record: unknown): string | undefined {
  if (typeof record !== 'object' || record === null) {
    return undefined;
  }
  return stringOf((record as { login?: unknown }).login);
}

function directoryOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? '.' : path.slice(0, index);
}

function isSkippedPath(path: string): boolean {
  const base = path.slice(path.lastIndexOf('/') + 1);
  return (
    path === 'dist' ||
    path.startsWith('dist/') ||
    path.includes('/dist/') ||
    path.includes('node_modules/') ||
    base.endsWith('.lock') ||
    base.includes('-lock.') ||
    base.endsWith('.snap') ||
    base.includes('.min.')
  );
}

function compareByPath(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

async function gitText(
  context: AdapterContext,
  args: readonly string[],
  label: string,
): Promise<string> {
  const result = await run(['git', ...args], {
    cwd: context.workspaceRoot,
    env: gitEnv(),
    timeoutMs: GIT_TIMEOUT_MS,
    maxBufferBytes: GIT_MAX_BUFFER_BYTES,
  });
  if (result.spawnError !== undefined) {
    throw new ArtifactError(
      `git source adapter cannot run git: ${errorMessage(result.spawnError)}`,
    );
  }
  if (result.timedOut) {
    throw new ArtifactError(
      `git source adapter: git ${label} timed out after ${GIT_TIMEOUT_MS} ms`,
    );
  }
  if (result.status !== 0) {
    throw new ArtifactError(
      `git source adapter: git ${label} failed with exit code ${String(result.status)}: ${result.stderr.trim()}`,
    );
  }
  return result.stdout;
}

interface GhJsonOutcome {
  readonly ok: boolean;
  readonly value: unknown;
  readonly reason: string;
}

async function ghJson(
  context: AdapterContext,
  args: readonly string[],
  label: string,
  acceptPendingExit: boolean,
): Promise<GhJsonOutcome> {
  let stdout: string;
  let status: number | null;
  let stderr: string;
  let spawnError: Error | undefined;
  let timedOut: boolean;
  try {
    const result = await run(['gh', ...args], {
      cwd: context.workspaceRoot,
      env: gitEnv(),
      timeoutMs: GH_TIMEOUT_MS,
      maxBufferBytes: GH_MAX_BUFFER_BYTES,
    });
    stdout = result.stdout;
    status = result.status;
    stderr = result.stderr;
    spawnError = result.spawnError;
    timedOut = result.timedOut;
  } catch (error) {
    return {
      ok: false,
      value: undefined,
      reason: clip(firstLineOf(errorMessage(error)), MAX_NOTE_CHARS),
    };
  }
  if (spawnError !== undefined) {
    return {
      ok: false,
      value: undefined,
      reason: clip(
        `gh is not available: ${errorMessage(spawnError)}`,
        MAX_NOTE_CHARS,
      ),
    };
  }
  if (timedOut) {
    return {
      ok: false,
      value: undefined,
      reason: `gh ${label} timed out after ${GH_TIMEOUT_MS} ms`,
    };
  }
  if (status !== 0 && !(acceptPendingExit && status === 8)) {
    return {
      ok: false,
      value: undefined,
      reason: clip(
        `gh ${label} failed with exit code ${String(status)}: ${firstLineOf(stderr) || 'no error output'}`,
        MAX_NOTE_CHARS,
      ),
    };
  }
  try {
    return { ok: true, value: JSON.parse(stdout) as unknown, reason: '' };
  } catch {
    return {
      ok: false,
      value: undefined,
      reason: `gh ${label} returned output that is not valid JSON`,
    };
  }
}

async function resolveCommit(
  context: AdapterContext,
  refName: string,
): Promise<string> {
  const stdout = await gitText(
    context,
    ['rev-parse', '--verify', `${refName}^{commit}`],
    `rev-parse ${refName}`,
  );
  const oid = stdout.trim();
  if (!OID_PATTERN.test(oid)) {
    throw new ArtifactError(
      `git rev-parse returned an unexpected value for ${refName}: ${oid}`,
    );
  }
  return oid;
}

function parseNameStatusZ(text: string): readonly ChangeEntry[] {
  const fields = text.split('\0');
  const entries: ChangeEntry[] = [];
  let index = 0;
  while (index < fields.length) {
    const token = fields[index];
    if (token === undefined || token.length === 0) {
      index += 1;
      continue;
    }
    const letter = token.charAt(0);
    const rawScore = token.slice(1);
    const similarity =
      rawScore.length > 0 ? Number.parseInt(rawScore, 10) : undefined;
    if (letter === 'R' || letter === 'C') {
      const oldPath = fields[index + 1];
      const newPath = fields[index + 2];
      index += 3;
      if (oldPath === undefined || newPath === undefined) {
        break;
      }
      entries.push({
        status: letter === 'R' ? 'renamed' : 'added',
        path: newPath,
        old_path: oldPath,
        similarity:
          similarity !== undefined && !Number.isNaN(similarity)
            ? similarity
            : undefined,
      });
      continue;
    }
    const path = fields[index + 1];
    index += 2;
    if (path === undefined) {
      break;
    }
    entries.push({ status: STATUS_BY_LETTER[letter] ?? 'modified', path });
  }
  return entries;
}

function parseNumstatZ(text: string): readonly NumstatEntry[] {
  const entries: NumstatEntry[] = [];
  let index = 0;
  while (index < text.length) {
    const firstTab = text.indexOf('\t', index);
    if (firstTab < 0) {
      break;
    }
    const secondTab = text.indexOf('\t', firstTab + 1);
    if (secondTab < 0) {
      break;
    }
    const firstNul = text.indexOf('\0', secondTab + 1);
    if (firstNul < 0) {
      break;
    }
    const addRaw = text.slice(index, firstTab);
    const delRaw = text.slice(firstTab + 1, secondTab);
    const binary = addRaw === '-' || delRaw === '-';
    const firstPath = text.slice(secondTab + 1, firstNul);
    if (firstPath.length === 0) {
      const secondNul = text.indexOf('\0', firstNul + 1);
      if (secondNul < 0) {
        break;
      }
      const thirdNul = text.indexOf('\0', secondNul + 1);
      if (thirdNul < 0) {
        break;
      }
      entries.push({
        path: text.slice(secondNul + 1, thirdNul),
        old_path: text.slice(firstNul + 1, secondNul),
        additions: parseCountPart(addRaw),
        deletions: parseCountPart(delRaw),
        binary,
      });
      index = thirdNul + 1;
      continue;
    }
    entries.push({
      path: firstPath,
      additions: parseCountPart(addRaw),
      deletions: parseCountPart(delRaw),
      binary,
    });
    index = firstNul + 1;
  }
  return entries;
}

function parseCountPart(raw: string): number {
  if (raw === '-') {
    return 0;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function parseCommitLog(text: string): readonly ParsedCommit[] {
  const commits: ParsedCommit[] = [];
  for (const rawRecord of text.split(RECORD_SEPARATOR)) {
    const record = rawRecord.trim();
    if (record.length === 0) {
      continue;
    }
    const fields = record.split(UNIT_SEPARATOR);
    const oid = fields[0] ?? '';
    if (!OID_PATTERN.test(oid)) {
      continue;
    }
    const epoch = Number.parseInt(fields[3] ?? '', 10);
    commits.push({
      oid,
      author: (fields[1] ?? '').trim(),
      authoredAt: (fields[2] ?? '').trim(),
      epoch: Number.isNaN(epoch) ? 0 : epoch,
      subject: (fields[4] ?? '').trim(),
      body: fields.slice(5).join(UNIT_SEPARATOR).trim(),
    });
  }
  return commits.sort(
    (left, right) =>
      left.epoch - right.epoch || compareByPath(left.oid, right.oid),
  );
}

function parseCount(text: string): number {
  const parsed = Number.parseInt(text.trim(), 10);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function readInterpretation(
  workspaceRoot: string,
  relativePath: string,
): InterpretationFile {
  const root = resolve(workspaceRoot);
  let realRoot: string;
  try {
    realRoot = realpathSync(root);
  } catch {
    realRoot = root;
  }
  const target = resolve(root, relativePath);
  const rel = relative(root, target);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
    throw new ArtifactError(
      `interpretation file must stay inside the workspace: ${relativePath}`,
    );
  }
  let text: string;
  try {
    const realTarget = realpathSync(target);
    if (relative(realRoot, realTarget).startsWith('..')) {
      throw new Error('resolves outside the workspace through a symlink');
    }
    text = readFileSync(realTarget, 'utf8');
  } catch (error) {
    throw new ArtifactError(
      `cannot read interpretation file ${relativePath}: ${errorMessage(error)}`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (error) {
    throw new ArtifactError(
      `interpretation file ${relativePath} is not valid JSON: ${errorMessage(error)}`,
    );
  }
  return parseInterpretationFile(parsed);
}

function normalizeReviewState(
  value: string | undefined,
): WalkGhReview['state'] {
  const upper = (value ?? '').toUpperCase();
  return REVIEW_STATES.has(upper)
    ? (upper as WalkGhReview['state'])
    : 'COMMENTED';
}

function normalizeCheckBucket(
  value: string | undefined,
): WalkGhCheck['bucket'] {
  const lower = (value ?? '').toLowerCase();
  return CHECK_BUCKETS.has(lower)
    ? (lower as WalkGhCheck['bucket'])
    : 'pending';
}

function collectReviews(
  raw: unknown,
  truncatedSections: Set<string>,
): readonly WalkGhReview[] {
  const list = Array.isArray(raw) ? raw : [];
  const drafts = list.map((item) => {
    const record = asRecord(item);
    const rawBody = stringOf(record.body);
    if (rawBody !== undefined && rawBody.length > MAX_REVIEW_BODY_CHARS) {
      truncatedSections.add('gh:bodies');
    }
    return {
      login: clip(loginOf(record.author) ?? '', MAX_AUTHOR_CHARS),
      state: normalizeReviewState(stringOf(record.state)),
      submittedAt: stringOf(record.submittedAt),
      body:
        rawBody === undefined
          ? undefined
          : clip(rawBody, MAX_REVIEW_BODY_CHARS),
    };
  });
  if (drafts.length > MAX_REVIEW_ROWS) {
    truncatedSections.add('gh:reviews');
  }
  drafts.sort(
    (left, right) =>
      (left.submittedAt ?? '').localeCompare(right.submittedAt ?? '') ||
      compareByPath(left.login, right.login) ||
      compareByPath(left.body ?? '', right.body ?? ''),
  );
  return drafts.slice(0, MAX_REVIEW_ROWS).map((draft, index) => ({
    id: `rev-${String(index + 1).padStart(3, '0')}`,
    author_login: draft.login,
    state: draft.state,
    ...(draft.submittedAt !== undefined
      ? { submitted_at: clip(draft.submittedAt, 40) }
      : {}),
    ...(draft.body !== undefined && draft.body.length > 0
      ? { body_excerpt: draft.body }
      : {}),
  }));
}

function collectComments(
  raw: unknown,
  truncatedSections: Set<string>,
): readonly WalkGhComment[] {
  const list = Array.isArray(raw) ? raw : [];
  const drafts = list.map((item) => {
    const record = asRecord(item);
    const rawBody = stringOf(record.body);
    if (rawBody !== undefined && rawBody.length > MAX_COMMENT_BODY_CHARS) {
      truncatedSections.add('gh:bodies');
    }
    return {
      login: clip(loginOf(record.author) ?? '', MAX_AUTHOR_CHARS),
      createdAt: stringOf((record as { createdAt?: unknown }).createdAt) ?? '',
      body:
        rawBody === undefined
          ? undefined
          : clip(rawBody, MAX_COMMENT_BODY_CHARS),
    };
  });
  if (drafts.length > MAX_COMMENT_ROWS) {
    truncatedSections.add('gh:comments');
  }
  drafts.sort(
    (left, right) =>
      left.createdAt.localeCompare(right.createdAt) ||
      compareByPath(left.login, right.login) ||
      compareByPath(left.body ?? '', right.body ?? ''),
  );
  return drafts.slice(0, MAX_COMMENT_ROWS).map((draft, index) => ({
    id: `cmt-${String(index + 1).padStart(3, '0')}`,
    author_login: draft.login,
    ...(draft.body !== undefined && draft.body.length > 0
      ? { body_excerpt: draft.body }
      : {}),
  }));
}

function collectChecks(
  raw: unknown,
  truncatedSections: Set<string>,
): readonly WalkGhCheck[] {
  const list = Array.isArray(raw) ? raw : [];
  const drafts = list
    .map((item) => {
      const record = asRecord(item) as GhCheckRecord;
      const name = stringOf(record.name);
      if (name === undefined) {
        truncatedSections.add('gh:checks');
        return undefined;
      }
      const workflow = stringOf(record.workflow);
      if (name.length > 120 || (workflow?.length ?? 0) > 120) {
        truncatedSections.add('gh:checks');
      }
      return {
        name,
        bucket: normalizeCheckBucket(stringOf(record.bucket)),
        workflow: workflow === undefined ? undefined : clip(workflow, 120),
      };
    })
    .filter((draft): draft is NonNullable<typeof draft> => draft !== undefined);
  if (drafts.length > MAX_CHECK_ROWS) {
    truncatedSections.add('gh:checks');
  }
  drafts.sort(
    (left, right) =>
      compareByPath(left.name, right.name) ||
      compareByPath(left.workflow ?? '', right.workflow ?? '') ||
      compareByPath(left.bucket, right.bucket),
  );
  const counters = new Map<string, number>();
  return drafts.slice(0, MAX_CHECK_ROWS).map((draft) => {
    const seen = counters.get(draft.name) ?? 0;
    counters.set(draft.name, seen + 1);
    return {
      id: seen === 0 ? draft.name : `${draft.name}#${String(seen + 1)}`,
      name: draft.name,
      bucket: draft.bucket,
      ...(draft.workflow !== undefined ? { workflow: draft.workflow } : {}),
    };
  });
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function buildGhPr(data: GhViewRecord, number: number): WalkGhPr {
  const isDraft = data.isDraft === true;
  const rawState = stringOf(data.state)?.toLowerCase() ?? '';
  const state: NonNullable<WalkGhPr['state']> = isDraft
    ? 'draft'
    : rawState === 'open' || rawState === 'closed' || rawState === 'merged'
      ? rawState
      : 'unknown';
  const decision = stringOf(data.reviewDecision);
  const reviewDecision =
    decision === 'APPROVED' ||
    decision === 'CHANGES_REQUESTED' ||
    decision === 'REVIEW_REQUIRED'
      ? decision
      : undefined;
  const title = stringOf(data.title);
  const url = stringOf(data.url);
  const author = loginOf(data.author);
  const baseRef = stringOf(data.baseRefName);
  const headRef = stringOf(data.headRefName);
  return {
    number,
    ...(title !== undefined ? { title: clip(title, 300) } : {}),
    ...(url !== undefined ? { url: clip(url, 300) } : {}),
    ...(author !== undefined
      ? { author_login: clip(author, MAX_AUTHOR_CHARS) }
      : {}),
    state,
    is_draft: isDraft,
    ...(baseRef !== undefined ? { base_ref: clip(baseRef, 200) } : {}),
    ...(headRef !== undefined ? { head_ref: clip(headRef, 200) } : {}),
    ...(reviewDecision !== undefined
      ? { review_decision: reviewDecision }
      : {}),
  };
}

async function collectGh(
  context: AdapterContext,
  ref: { readonly prNumber?: number; readonly repository?: string },
  baseOid: string,
  headOid: string,
  truncatedSections: Set<string>,
): Promise<GhOutcome> {
  if (ref.prNumber === undefined) {
    return {
      gh: { collected: false, reason: 'no pull request number was supplied' },
      notes: [
        'gh facts were not requested; pass --pr <number> to collect pull request facts',
      ],
      findings: [],
    };
  }
  const repoArgs: string[] =
    ref.repository !== undefined ? ['--repo', ref.repository] : [];
  const view = await ghJson(
    context,
    ['pr', 'view', String(ref.prNumber), '--json', GH_VIEW_FIELDS, ...repoArgs],
    'pr view',
    false,
  );
  if (!view.ok) {
    return {
      gh: { collected: false, reason: view.reason },
      notes: [`gh collection failed: ${view.reason}`],
      findings: [],
    };
  }
  const data = view.value as GhViewRecord;
  const findings: Finding[] = [];
  const ghHeadOid = stringOf(data.headRefOid);
  if (
    ghHeadOid !== undefined &&
    OID_PATTERN.test(ghHeadOid) &&
    ghHeadOid !== headOid
  ) {
    findings.push({
      code: WALK_GIT_GH_DIVERGENCE,
      severity: 'error',
      path: 'pr/head_oid',
      message: `local head ${headOid} does not match the pull request head recorded by gh (${ghHeadOid}); fetch the branch before building`,
    });
  }
  const ghBaseOid = stringOf(data.baseRefOid);
  if (
    ghBaseOid !== undefined &&
    OID_PATTERN.test(ghBaseOid) &&
    ghBaseOid !== baseOid
  ) {
    findings.push({
      code: WALK_GIT_GH_DIVERGENCE,
      severity: 'error',
      path: 'pr/base_oid',
      message: `local base ${baseOid} does not match the base branch tip recorded by gh (${ghBaseOid}); fetch the base branch before building`,
    });
  }
  const checks = await ghJson(
    context,
    [
      'pr',
      'checks',
      String(ref.prNumber),
      '--json',
      'bucket,name,workflow',
      ...repoArgs,
    ],
    'pr checks',
    true,
  );
  const notes = [`gh collected pull request #${String(ref.prNumber)}`];
  if (!checks.ok) {
    notes.push(`gh checks could not be collected: ${checks.reason}`);
  }
  return {
    gh: {
      collected: true,
      pr: buildGhPr(data, ref.prNumber),
      reviews: {
        rows: collectReviews(data.reviews, truncatedSections),
        provenance: VERIFIED_GH,
      },
      comments: {
        rows: collectComments(data.comments, truncatedSections),
        provenance: VERIFIED_GH,
      },
      checks: {
        rows: checks.ok ? collectChecks(checks.value, truncatedSections) : [],
        provenance: VERIFIED_GH,
      },
    },
    notes,
    findings,
  };
}

function defaultFocusPaths(
  changes: readonly ChangeEntry[],
  numstats: readonly NumstatEntry[],
): readonly string[] {
  const stats = new Map(numstats.map((entry) => [entry.path, entry]));
  return changes
    .filter((entry) => !isSkippedPath(entry.path))
    .map((entry) => {
      const stat = stats.get(entry.path);
      return {
        path: entry.path,
        churn:
          (stat?.additions ?? 0) +
          (stat?.deletions ?? 0) +
          (stat?.binary === true ? 1 : 0),
      };
    })
    .sort(
      (left, right) =>
        right.churn - left.churn || compareByPath(left.path, right.path),
    )
    .slice(0, DEFAULT_FOCUS_COUNT)
    .map((entry) => entry.path);
}

function selectFocus(
  interpretation: InterpretationFile,
  changes: readonly ChangeEntry[],
  numstats: readonly NumstatEntry[],
  findings: Finding[],
): FocusSelection {
  const changed = new Set(changes.map((entry) => entry.path));
  const selected: string[] = [];
  for (const request of interpretation.focus_requests ?? []) {
    if (!changed.has(request.path)) {
      findings.push({
        code: WALK_FOCUS_DOWNGRADED,
        severity: 'warning',
        path: 'interpretation/focus_requests',
        message: `focus request "${request.path}" is not part of the change set and was dropped`,
      });
      continue;
    }
    if (selected.length >= MAX_FOCUS_FILES) {
      findings.push({
        code: WALK_FOCUS_DOWNGRADED,
        severity: 'warning',
        path: 'interpretation/focus_requests',
        message: `focus request "${request.path}" exceeds the ${String(MAX_FOCUS_FILES)} focus file cap and was dropped`,
      });
      continue;
    }
    selected.push(request.path);
  }
  if (selected.length > 0) {
    return { paths: selected, mode: 'requests' };
  }
  return { paths: defaultFocusPaths(changes, numstats), mode: 'default' };
}

function findFileDiff(
  path: string,
  diffs: readonly FileDiff[],
): FileDiff | undefined {
  return (
    diffs.find(
      (candidate) =>
        (candidate.new_path === '/dev/null'
          ? candidate.old_path
          : candidate.new_path) === path,
    ) ?? diffs.find((candidate) => candidate.old_path === path)
  );
}

function toWalkHunkLine(line: DiffLine, text: string): WalkHunkLine {
  if (line.t === '+') {
    return { t: '+', n: line.n ?? 0, x: text };
  }
  if (line.t === '-') {
    return { t: '-', o: line.o ?? 0, x: text };
  }
  return { t: ' ', o: line.o ?? 0, n: line.n ?? 0, x: text };
}

function buildFocusFile(
  path: string,
  change: ChangeEntry | undefined,
  diffs: readonly FileDiff[],
  truncatedSections: Set<string>,
): WalkFocusFile {
  const status = change?.status ?? 'modified';
  const diff = findFileDiff(path, diffs);
  let truncated = false;
  const hunks: WalkHunk[] = [];
  if (diff !== undefined && !diff.binary) {
    for (const [hunkIndex, hunk] of diff.hunks.entries()) {
      if (hunkIndex >= MAX_HUNKS_PER_FILE) {
        truncated = true;
        truncatedSections.add('focus_files:hunks');
        break;
      }
      const header = clipLine(hunk.header, 200);
      if (header !== hunk.header) {
        truncated = true;
        truncatedSections.add('focus_files:hunks');
      }
      const lines: WalkHunkLine[] = [];
      for (const line of hunk.lines) {
        if (lines.length >= MAX_LINES_PER_HUNK) {
          truncated = true;
          truncatedSections.add('focus_files:lines');
          break;
        }
        const text = clipLine(line.x, MAX_LINE_CHARS);
        if (text !== line.x) {
          truncated = true;
          truncatedSections.add('focus_files:lines');
        }
        lines.push(toWalkHunkLine(line, text));
      }
      hunks.push({
        header,
        old_start: hunk.old_start,
        old_lines: hunk.old_lines,
        new_start: hunk.new_start,
        new_lines: hunk.new_lines,
        lines,
      });
    }
  }
  let file: WalkFocusFile = {
    path,
    status,
    truncated,
    hunks,
    ...(change?.old_path !== undefined && change.status === 'renamed'
      ? { old_path: change.old_path }
      : {}),
  };
  while (byteLengthOf(file) > MAX_FOCUS_FILE_BYTES && file.hunks.length > 0) {
    file = { ...file, hunks: file.hunks.slice(0, -1), truncated: true };
    truncatedSections.add('focus_files:bytes');
  }
  return file;
}

async function collectFocusFiles(
  context: AdapterContext,
  mergeBaseOid: string,
  headOid: string,
  paths: readonly string[],
  changes: readonly ChangeEntry[],
  truncatedSections: Set<string>,
): Promise<readonly WalkFocusFile[]> {
  if (paths.length === 0) {
    return [];
  }
  const changeByPath = new Map(
    changes.map((entry) => [entry.path, entry] as const),
  );
  const oldPaths = paths.flatMap((path) => {
    const change = changeByPath.get(path);
    return change?.status === 'renamed' && change.old_path !== undefined
      ? [change.old_path]
      : [];
  });
  const pathspec = [...new Set([...paths, ...oldPaths])];
  const diffText = await gitText(
    context,
    [
      'diff',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '-U3',
      '--find-renames',
      mergeBaseOid,
      headOid,
      '--',
      ...pathspec,
    ],
    'diff',
  );
  const diffs = parseUnifiedDiff(diffText);
  const built = paths.map((path) =>
    buildFocusFile(path, changeByPath.get(path), diffs, truncatedSections),
  );
  const kept: WalkFocusFile[] = [];
  let total = 0;
  for (const file of built) {
    let candidate = file;
    if (total + byteLengthOf(candidate) > MAX_FOCUS_TOTAL_BYTES) {
      candidate = { ...file, hunks: [], truncated: true };
      truncatedSections.add('focus_files:bytes');
      if (total + byteLengthOf(candidate) > MAX_FOCUS_TOTAL_BYTES) {
        continue;
      }
    }
    kept.push(candidate);
    total += byteLengthOf(candidate);
  }
  return kept;
}

function buildFileRows(
  changes: readonly ChangeEntry[],
  numstats: readonly NumstatEntry[],
  embedded: ReadonlySet<string>,
  truncatedSections: Set<string>,
): readonly WalkFileRow[] {
  const stats = new Map(numstats.map((entry) => [entry.path, entry] as const));
  const sorted = [...changes].sort((left, right) =>
    compareByPath(left.path, right.path),
  );
  if (sorted.length > MAX_FILE_ROWS) {
    truncatedSections.add('files');
  }
  return sorted.slice(0, MAX_FILE_ROWS).map((entry) => {
    const stat = stats.get(entry.path);
    return {
      path: entry.path,
      ...(entry.status === 'renamed' && entry.old_path !== undefined
        ? { old_path: entry.old_path }
        : {}),
      status: entry.status,
      ...(entry.status === 'renamed' && entry.similarity !== undefined
        ? { similarity: entry.similarity }
        : {}),
      additions: stat?.additions ?? 0,
      deletions: stat?.deletions ?? 0,
      binary: stat?.binary ?? false,
      directory: directoryOf(entry.path),
      has_hunks: embedded.has(entry.path),
    };
  });
}

function buildCommitRows(
  parsed: readonly ParsedCommit[],
  truncatedSections: Set<string>,
): readonly WalkCommitRow[] {
  if (parsed.length > MAX_COMMIT_ROWS) {
    truncatedSections.add('commits');
  }
  return parsed.slice(0, MAX_COMMIT_ROWS).map((commit) => {
    if (
      commit.author.length > MAX_AUTHOR_CHARS ||
      commit.subject.length > MAX_SUBJECT_CHARS ||
      commit.body.length > MAX_BODY_CHARS
    ) {
      truncatedSections.add('commits');
    }
    return {
      id: `c:${commit.oid}`,
      oid: commit.oid,
      author_name: clip(commit.author, MAX_AUTHOR_CHARS),
      authored_at: clip(commit.authoredAt, 40),
      subject: clip(commit.subject, MAX_SUBJECT_CHARS),
      ...(commit.body.length > 0
        ? { body_excerpt: clip(commit.body, MAX_BODY_CHARS) }
        : {}),
    };
  });
}

function buildInterpretation(file: InterpretationFile): WalkInterpretation {
  return {
    executive_summary: { ...file.executive_summary, provenance: AUTHORED },
    ...(file.narrative !== undefined
      ? { narrative: { rows: file.narrative, provenance: AUTHORED } }
      : {}),
    ...(file.file_intents !== undefined
      ? { file_intents: { rows: file.file_intents, provenance: AUTHORED } }
      : {}),
    ...(file.walkthrough !== undefined
      ? { walkthrough: { rows: file.walkthrough, provenance: AUTHORED } }
      : {}),
    ...(file.findings !== undefined
      ? { findings: { rows: file.findings, provenance: AUTHORED } }
      : {}),
    ...(file.risk !== undefined
      ? { risk: { ...file.risk, provenance: AUTHORED } }
      : {}),
    ...(file.verification !== undefined
      ? { verification: { ...file.verification, provenance: AUTHORED } }
      : {}),
    ...(file.open_questions !== undefined
      ? { open_questions: file.open_questions }
      : {}),
  };
}

function composePayload(
  body: Omit<PrWalkthroughPayload, 'budget'>,
  truncatedSections: Set<string>,
): { readonly payload: PrWalkthroughPayload; readonly budget: WalkBudget } {
  const truncatedSectionsList = [...truncatedSections]
    .sort()
    .slice(0, MAX_TRUNCATED_SECTIONS);
  let budget: WalkBudget = {
    payload_bytes: 0,
    focus_bytes: byteLengthOf(body.facts.focus_files),
    truncated_sections: truncatedSectionsList,
  };
  let payload: PrWalkthroughPayload = { ...body, budget };
  let previous = -1;
  for (
    let attempt = 0;
    attempt < 4 && budget.payload_bytes !== previous;
    attempt += 1
  ) {
    previous = budget.payload_bytes;
    const size = byteLengthOf(payload);
    if (size !== budget.payload_bytes) {
      budget = { ...budget, payload_bytes: size };
      payload = { ...body, budget };
    }
  }
  return { payload, budget };
}

function payloadCap(env: NodeJS.ProcessEnv): number {
  const raw = env[PAYLOAD_CAP_ENV];
  if (raw === undefined) {
    return PAYLOAD_BYTES_CAP;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : PAYLOAD_BYTES_CAP;
}

export const gitPrSourceAdapter: SourceAdapter = {
  sourceType: 'git-pr',
  artifactTypeIds: ['pr-walkthrough'],
  async load(ref: SourceRef, context: AdapterContext): Promise<AdapterOutput> {
    if (ref.kind !== 'git-pr') {
      throw new ArtifactError(
        `source adapter git-pr requires a source ref of kind git-pr, got ${ref.kind}`,
      );
    }
    if (ref.base.length === 0 || ref.head.length === 0) {
      throw new ArtifactError(
        'git-pr source ref requires non-empty base and head refs',
      );
    }
    if (ref.base.length > 200 || ref.head.length > 200) {
      throw new ArtifactError(
        'git-pr source ref base/head refs must be at most 200 characters',
      );
    }
    if (
      ref.repository !== undefined &&
      !REPOSITORY_PATTERN.test(ref.repository)
    ) {
      throw new ArtifactError(
        `git-pr repository "${ref.repository}" must look like owner/repo`,
      );
    }
    const truncatedSections = new Set<string>();
    const baseOid = await resolveCommit(context, ref.base);
    const headOid = await resolveCommit(context, ref.head);
    const mergeBaseOid = (
      await gitText(context, ['merge-base', baseOid, headOid], 'merge-base')
    ).trim();
    if (!OID_PATTERN.test(mergeBaseOid)) {
      throw new ArtifactError(
        `git merge-base returned an unexpected value: ${mergeBaseOid}`,
      );
    }
    const changeEntries = parseNameStatusZ(
      await gitText(
        context,
        [
          'diff',
          '--find-renames',
          '--name-status',
          '-z',
          mergeBaseOid,
          headOid,
        ],
        'name-status',
      ),
    );
    const numstatEntries = parseNumstatZ(
      await gitText(
        context,
        ['diff', '--find-renames', '--numstat', '-z', mergeBaseOid, headOid],
        'numstat',
      ),
    );
    const parsedCommits = parseCommitLog(
      await gitText(
        context,
        [
          'log',
          '--no-merges',
          `--format=${GIT_LOG_FORMAT}`,
          `${mergeBaseOid}..${headOid}`,
        ],
        'log',
      ),
    );
    const mergesCount = parseCount(
      await gitText(
        context,
        ['rev-list', '--merges', '--count', `${mergeBaseOid}..${headOid}`],
        'rev-list',
      ),
    );
    const interpretation = readInterpretation(
      context.workspaceRoot,
      ref.interpretation,
    );
    const findings: Finding[] = [];
    const ghOutcome = await collectGh(
      context,
      ref,
      baseOid,
      headOid,
      truncatedSections,
    );
    findings.push(...ghOutcome.findings);
    const focus = selectFocus(
      interpretation,
      changeEntries,
      numstatEntries,
      findings,
    );
    const focusFiles = await collectFocusFiles(
      context,
      mergeBaseOid,
      headOid,
      focus.paths,
      changeEntries,
      truncatedSections,
    );
    const embeddedPaths = new Set(
      focusFiles
        .filter((file) => file.hunks.length > 0)
        .map((file) => file.path),
    );
    const commitRows = buildCommitRows(parsedCommits, truncatedSections);
    const fileRows = buildFileRows(
      changeEntries,
      numstatEntries,
      embeddedPaths,
      truncatedSections,
    );
    const gh = ghOutcome.gh;
    const facts: WalkFacts = {
      diff_summary: {
        files_changed: changeEntries.length,
        additions: numstatEntries.reduce(
          (sum, entry) => sum + entry.additions,
          0,
        ),
        deletions: numstatEntries.reduce(
          (sum, entry) => sum + entry.deletions,
          0,
        ),
        commits_count: parsedCommits.length,
        merges_count: mergesCount,
        binary_files: numstatEntries.filter((entry) => entry.binary).length,
        renames: changeEntries.filter((entry) => entry.status === 'renamed')
          .length,
        provenance: VERIFIED_DIFF,
      },
      files: { rows: fileRows, provenance: VERIFIED_DIFF },
      commits: { rows: commitRows, provenance: VERIFIED_LOG },
      focus_files: { rows: focusFiles, provenance: DERIVED_DIFF_PARSE },
      gh,
    };
    const notes = [
      `git range ${ref.base}..${ref.head} at merge-base ${mergeBaseOid}`,
      focus.mode === 'requests'
        ? `focus: ${String(focus.paths.length)} file(s) from interpretation focus_requests`
        : `focus: default selection, ${String(focus.paths.length)} file(s) by churn`,
    ];
    notes.push(...ghOutcome.notes);
    if (numstatEntries.length !== changeEntries.length) {
      notes.push(
        `numstat disagreed with name-status on file count (${String(numstatEntries.length)} vs ${String(changeEntries.length)})`,
      );
    }
    if (truncatedSections.size > 0) {
      notes.push(
        `facts were truncated in: ${[...truncatedSections].sort().join(', ')}`,
      );
    }
    const pr: WalkPr = {
      platform: gh.collected && gh.pr !== undefined ? 'github' : 'none',
      ...(ref.repository !== undefined ? { repository: ref.repository } : {}),
      ...(ref.prNumber !== undefined ? { number: ref.prNumber } : {}),
      base_ref: ref.base,
      head_ref: ref.head,
      base_oid: baseOid,
      head_oid: headOid,
      merge_base_oid: mergeBaseOid,
    };
    const body: Omit<PrWalkthroughPayload, 'budget'> = {
      title: clip(
        interpretation.title ?? `PR walkthrough: ${ref.base}...${ref.head}`,
        160,
      ),
      pr,
      collection: {
        adapter: 'git-pr',
        notes: notes
          .slice(0, MAX_COLLECTION_NOTES)
          .map((note) => clip(note, MAX_NOTE_CHARS)),
        provenance: VERIFIED_DIFF,
      },
      facts,
      interpretation: buildInterpretation(interpretation),
    };
    const { payload, budget } = composePayload(body, truncatedSections);
    const cap = payloadCap(process.env);
    if (budget.payload_bytes > cap) {
      findings.push({
        code: WALK_PAYLOAD_OVERSIZE,
        severity: 'error',
        path: 'budget/payload_bytes',
        message: `pr-walkthrough payload is ${String(budget.payload_bytes)} bytes, above the ${String(cap)}-byte cap; set ${PAYLOAD_CAP_ENV} to raise it`,
      });
    }
    return {
      payload: {
        schema_version: SUPPORTED_SCHEMA_VERSION,
        artifact_type: prWalkthroughArtifactType.typeId,
        payload,
      },
      fingerprint: fingerprint(payload),
      provenance: { sourceType: 'git-pr', ref },
      findings,
    };
  },
};
