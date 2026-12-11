import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { gitEnv } from '@workspace/process';
import { createGitRepo } from '@workspace/test-utils';

import { WALK_GIT_GH_DIVERGENCE } from '../src/domain/codes';
import { gitPrSourceAdapter } from '../src/sources/git-pr';

const GH_SCRIPT = `#!/bin/sh
dir="$VA_FAKE_GH_DIR"
mode="ok"
if [ -f "$dir/mode" ]; then mode="$(cat "$dir/mode")"; fi
if [ "$1" = "pr" ] && [ "$2" = "view" ]; then
  case "$mode" in
    fail) echo "GraphQL: fake pull request not found" >&2; exit 3;;
    badjson) printf 'this is not json'; exit 0;;
    *) cat "$dir/pr-view.json"; exit 0;;
  esac
fi
if [ "$1" = "pr" ] && [ "$2" = "checks" ]; then
  case "$mode" in
    fail) echo "checks unavailable" >&2; exit 4;;
    *) cat "$dir/pr-checks.json"; exit "$VA_FAKE_GH_CHECKS_EXIT";;
  esac
fi
echo "unexpected gh invocation" >&2
exit 64
`;

const GIT_SHIM = '#!/bin/sh\nexec /usr/bin/git "$@"\n';

const APP_BASE = 'const name = "app";\nconst port = 3000;\nstart();\n';
const APP_HEAD = 'const name = "app";\nconst port = 4000;\nstart();\n';
const MIN_INTERPRETATION = {
  interpretation_schema_version: 1,
  executive_summary: {
    text: 'A single commit retuning the app port; the churn is one modified line.',
  },
};

let repo: ReturnType<typeof createGitRepo>;
let fakeDir: string;
let shimDir: string;
let baseOid: string;
let headOid: string;

interface GhAdapterPayload {
  pr: {
    platform: string;
    repository?: string;
    number?: number;
    state: string;
    review_decision?: string;
  };
  collection: { notes: string[] };
  facts: {
    gh: {
      collected: boolean;
      reason?: string;
      pr?: Record<string, unknown>;
      reviews?: { rows: Record<string, unknown>[] };
      comments?: { rows: Record<string, unknown>[] };
      checks?: {
        rows: { id: string; name: string; bucket: string; workflow?: string }[];
      };
    };
  };
  budget: { truncated_sections: string[] };
}

interface AdapterSummary {
  payload: { payload: GhAdapterPayload };
  findings: {
    code: string;
    severity: string;
    path?: string;
    message: string;
  }[];
}

function setMode(mode: string): void {
  writeFileSync(join(fakeDir, 'mode'), mode);
}

function writeJson(name: string, value: unknown): void {
  writeFileSync(join(fakeDir, name), JSON.stringify(value));
}

function isoAtMinute(minute: number): string {
  return new Date(Date.UTC(2026, 11, 9, 8, minute)).toISOString();
}

function viewRecord(
  overrides: Record<string, unknown>,
): Record<string, unknown> {
  return {
    number: 24,
    title: 'Add pr walkthrough collector',
    url: 'https://github.example/ecoma-io/sabrefish/pull/24',
    author: { login: 'johnitvn' },
    state: 'OPEN',
    isDraft: false,
    baseRefName: 'main',
    headRefName: 'va/feature-impl',
    reviewDecision: 'CHANGES_REQUESTED',
    baseRefOid: baseOid,
    headRefOid: headOid,
    reviews: [],
    comments: [],
    ...overrides,
  };
}

async function loadWithGh(
  overrides: Record<string, unknown> = {},
  repository = 'ecoma-io/sabrefish',
): Promise<AdapterSummary> {
  const output = await gitPrSourceAdapter.load(
    {
      kind: 'git-pr',
      base: baseOid,
      head: headOid,
      interpretation: writeInterpretation(),
      repository,
      prNumber: 24,
      ...overrides,
    },
    { workspaceRoot: repo.dir, log: () => undefined },
  );
  return output as unknown as AdapterSummary;
}

function writeInterpretation(): string {
  const path = join(repo.dir, 'interp-gh.json');
  writeFileSync(path, JSON.stringify(MIN_INTERPRETATION));
  return path;
}

function ghOnPath(
  pathValue: () => string,
  testFn: () => Promise<void>,
): () => Promise<void> {
  return async () => {
    const previous = process.env.PATH;
    process.env.PATH = pathValue();
    try {
      await testFn();
    } finally {
      process.env.PATH = previous;
    }
  };
}

function withFakeGh(testFn: () => Promise<void>): () => Promise<void> {
  return ghOnPath(() => `${fakeDir}:/usr/bin:/bin`, testFn);
}

function withoutGh(testFn: () => Promise<void>): () => Promise<void> {
  return ghOnPath(() => shimDir, testFn);
}

beforeAll(() => {
  repo = createGitRepo({
    prefix: 'visual-artifacts-walk-gh-',
    files: { 'src/app.ts': APP_BASE },
  });
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'chore: fixture base']);
  baseOid = git(['rev-parse', 'HEAD']).trim();
  writeFileSync(join(repo.dir, 'src', 'app.ts'), APP_HEAD);
  git(['add', '-A']);
  git(
    ['commit', '-q', '-m', 'feat: retune the app port'],
    '2026-12-01T09:00:00+00:00',
  );
  headOid = git(['rev-parse', 'HEAD']).trim();
  fakeDir = mkdtempSync(join(tmpdir(), 'visual-artifacts-fake-gh-'));
  const script = join(fakeDir, 'gh');
  writeFileSync(script, GH_SCRIPT);
  chmodSync(script, 0o755);
  shimDir = mkdtempSync(join(tmpdir(), 'visual-artifacts-gh-shim-'));
  const shim = join(shimDir, 'git');
  writeFileSync(shim, GIT_SHIM);
  chmodSync(shim, 0o755);
  writeJson('pr-view.json', viewRecord({}));
  writeJson('pr-checks.json', [
    { name: 'ci/unit', bucket: 'PASS', workflow: 'ci' },
    { name: 'ci/lint', bucket: 'FAIL', workflow: 'ci' },
    { name: 'ci/deploy', bucket: 'weird', workflow: 'ci' },
    { name: 'ci/unit', bucket: 'pass', workflow: 'nightly' },
  ]);
  process.env.VA_FAKE_GH_DIR = fakeDir;
  process.env.VA_FAKE_GH_CHECKS_EXIT = '0';
}, 60_000);

afterAll(() => {
  delete process.env.VA_FAKE_GH_DIR;
  delete process.env.VA_FAKE_GH_CHECKS_EXIT;
  repo.cleanup();
  rmSync(fakeDir, { recursive: true, force: true });
  rmSync(shimDir, { recursive: true, force: true });
});

function git(args: string[], date?: string): string {
  return execFileSync('git', args, {
    cwd: repo.dir,
    encoding: 'utf8',
    env:
      date === undefined
        ? gitEnv()
        : { ...gitEnv(), GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  });
}

describe('git-pr gh collection', () => {
  it(
    'collects pull request facts through a scripted gh CLI',
    withFakeGh(async () => {
      setMode('ok');
      writeJson(
        'pr-view.json',
        viewRecord({
          reviews: [
            {
              author: { login: 'ada' },
              state: 'CHANGES_REQUESTED',
              submittedAt: '2026-12-09T15:00:00Z',
              body: 'Please add a collector test before merge.',
            },
            {
              author: { login: 'bob' },
              state: 'WEIRD',
              submittedAt: '2026-12-09T14:00:00Z',
              body: 'x'.repeat(700),
            },
          ],
          comments: [
            {
              author: { login: 'grace' },
              createdAt: '2026-12-09T16:00:00Z',
              body: 'Schema looks good to me.',
            },
          ],
        }),
      );
      const output = await loadWithGh();
      expect(output.findings).toEqual([]);
      const gh = output.payload.payload.facts.gh;
      expect(gh.collected).toBe(true);
      expect(output.payload.payload.pr).toMatchObject({
        platform: 'github',
        repository: 'ecoma-io/sabrefish',
        number: 24,
      });
      expect(gh.pr).toEqual(
        expect.objectContaining({
          number: 24,
          title: 'Add pr walkthrough collector',
          url: 'https://github.example/ecoma-io/sabrefish/pull/24',
          author_login: 'johnitvn',
          state: 'open',
          is_draft: false,
          base_ref: 'main',
          head_ref: 'va/feature-impl',
          review_decision: 'CHANGES_REQUESTED',
        }),
      );
      expect(gh.reviews?.rows).toEqual([
        {
          id: 'rev-001',
          author_login: 'bob',
          state: 'COMMENTED',
          submitted_at: '2026-12-09T14:00:00Z',
          body_excerpt: `${'x'.repeat(597)}...`,
        },
        {
          id: 'rev-002',
          author_login: 'ada',
          state: 'CHANGES_REQUESTED',
          submitted_at: '2026-12-09T15:00:00Z',
          body_excerpt: 'Please add a collector test before merge.',
        },
      ]);
      expect(gh.comments?.rows).toEqual([
        {
          id: 'cmt-001',
          author_login: 'grace',
          body_excerpt: 'Schema looks good to me.',
        },
      ]);
      expect(gh.checks?.rows).toEqual([
        {
          id: 'ci/deploy',
          name: 'ci/deploy',
          bucket: 'pending',
          workflow: 'ci',
        },
        { id: 'ci/lint', name: 'ci/lint', bucket: 'fail', workflow: 'ci' },
        { id: 'ci/unit', name: 'ci/unit', bucket: 'pass', workflow: 'ci' },
        {
          id: 'ci/unit#2',
          name: 'ci/unit',
          bucket: 'pass',
          workflow: 'nightly',
        },
      ]);
      expect(output.payload.payload.collection.notes).toContain(
        'gh collected pull request #24',
      );
      expect(output.payload.payload.budget.truncated_sections).toContain(
        'gh:bodies',
      );
    }),
  );

  it(
    'errors when the recorded gh oids diverge from the local range',
    withFakeGh(async () => {
      setMode('ok');
      writeJson(
        'pr-view.json',
        viewRecord({
          baseRefOid: 'b'.repeat(40),
          headRefOid: 'a'.repeat(40),
        }),
      );
      const output = await loadWithGh();
      expect(output.findings).toHaveLength(2);
      expect(output.findings.map((finding) => finding.code)).toEqual([
        WALK_GIT_GH_DIVERGENCE,
        WALK_GIT_GH_DIVERGENCE,
      ]);
      expect(output.findings.map((finding) => finding.path)).toEqual([
        'pr/head_oid',
        'pr/base_oid',
      ]);
      expect(output.findings[0]?.severity).toBe('error');
      expect(output.findings[0]?.message).toContain('does not match');
    }),
  );

  it(
    'reports an uncollected reason when the gh pr view fails',
    withFakeGh(async () => {
      setMode('fail');
      const output = await loadWithGh();
      const gh = output.payload.payload.facts.gh;
      expect(gh.collected).toBe(false);
      expect(gh.reason).toContain('gh pr view failed with exit code 3');
      expect(output.payload.payload.pr.platform).toBe('none');
      expect(
        output.payload.payload.collection.notes.some((note) =>
          note.startsWith('gh collection failed:'),
        ),
      ).toBe(true);
    }),
  );

  it(
    'reports an uncollected reason when gh prints non-JSON output',
    withFakeGh(async () => {
      setMode('badjson');
      const output = await loadWithGh();
      expect(output.payload.payload.facts.gh.collected).toBe(false);
      expect(output.payload.payload.facts.gh.reason).toContain(
        'gh pr view returned output that is not valid JSON',
      );
    }),
  );

  it(
    'accepts pending checks output from the gh pending exit code',
    withFakeGh(async () => {
      setMode('ok');
      writeJson(
        'pr-view.json',
        viewRecord({
          state: 'MERGED',
          isDraft: true,
          reviewDecision: undefined,
          reviews: 'not-a-list',
          comments: 'also-not-a-list',
        }),
      );
      writeJson('pr-checks.json', [
        { name: 'ci/deploy', bucket: 'pending', workflow: 'ci' },
        { bucket: 'pass', workflow: 'ci' },
        { name: 'ci/unit', bucket: 'pass', workflow: 'ci' },
        { name: 'ci/unit', bucket: 'pass', workflow: 'ci' },
      ]);
      process.env.VA_FAKE_GH_CHECKS_EXIT = '8';
      try {
        const output = await loadWithGh();
        expect(output.findings).toEqual([]);
        const gh = output.payload.payload.facts.gh;
        expect(gh.collected).toBe(true);
        expect(gh.pr).toEqual(
          expect.objectContaining({ state: 'draft', is_draft: true }),
        );
        expect(gh.pr).not.toHaveProperty('review_decision');
        expect(gh.reviews?.rows).toEqual([]);
        expect(gh.checks?.rows).toEqual([
          {
            id: 'ci/deploy',
            name: 'ci/deploy',
            bucket: 'pending',
            workflow: 'ci',
          },
          { id: 'ci/unit', name: 'ci/unit', bucket: 'pass', workflow: 'ci' },
          { id: 'ci/unit#2', name: 'ci/unit', bucket: 'pass', workflow: 'ci' },
        ]);
        expect(output.payload.payload.budget.truncated_sections).toContain(
          'gh:checks',
        );
        expect(
          output.payload.payload.collection.notes.some((note) =>
            note.startsWith('gh checks could not be collected:'),
          ),
        ).toBe(false);
      } finally {
        process.env.VA_FAKE_GH_CHECKS_EXIT = '0';
      }
    }),
  );

  it(
    'collects a minimal pull request record with defaults for missing fields',
    withFakeGh(async () => {
      setMode('ok');
      writeJson('pr-view.json', {
        number: 24,
        state: 'closed',
        isDraft: false,
        baseRefOid: baseOid,
        headRefOid: 'not-an-oid',
        reviews: [{ author: { login: 'carol' } }, {}],
        comments: [{ author: { login: 'dave' } }],
      });
      writeJson('pr-checks.json', [{ name: 'ci/bootstrap' }]);
      const output = await loadWithGh();
      expect(output.findings).toEqual([]);
      const gh = output.payload.payload.facts.gh;
      expect(gh.collected).toBe(true);
      expect(gh.pr).toEqual({
        number: 24,
        state: 'closed',
        is_draft: false,
      });
      expect(gh.reviews?.rows).toEqual([
        { id: 'rev-001', author_login: '', state: 'COMMENTED' },
        { id: 'rev-002', author_login: 'carol', state: 'COMMENTED' },
      ]);
      expect(gh.comments?.rows).toEqual([
        { id: 'cmt-001', author_login: 'dave' },
      ]);
      expect(gh.checks?.rows).toEqual([
        { id: 'ci/bootstrap', name: 'ci/bootstrap', bucket: 'pending' },
      ]);
    }),
  );

  it(
    'flags gh checks whose workflow name was clipped to the column cap',
    withFakeGh(async () => {
      setMode('ok');
      writeJson('pr-view.json', viewRecord({}));
      writeJson('pr-checks.json', [
        { name: 'ci/unit', bucket: 'pass', workflow: 'w'.repeat(200) },
      ]);
      const output = await loadWithGh();
      expect(output.findings).toEqual([]);
      expect(output.payload.payload.facts.gh.checks?.rows).toEqual([
        {
          id: 'ci/unit',
          name: 'ci/unit',
          bucket: 'pass',
          workflow: `${'w'.repeat(117)}...`,
        },
      ]);
      expect(output.payload.payload.budget.truncated_sections).toContain(
        'gh:checks',
      );
    }),
  );

  it(
    'does not flag gh checks that carry no workflow name',
    withFakeGh(async () => {
      setMode('ok');
      writeJson('pr-view.json', viewRecord({}));
      writeJson('pr-checks.json', [{ name: 'ci/unit', bucket: 'pass' }]);
      const output = await loadWithGh();
      expect(output.findings).toEqual([]);
      expect(output.payload.payload.facts.gh.checks?.rows).toEqual([
        { id: 'ci/unit', name: 'ci/unit', bucket: 'pass' },
      ]);
      expect(output.payload.payload.budget.truncated_sections).not.toContain(
        'gh:checks',
      );
    }),
  );

  it(
    'reports gh as unavailable when it is missing from PATH',
    withoutGh(async () => {
      const output = await loadWithGh();
      expect(output.payload.payload.facts.gh.collected).toBe(false);
      expect(output.payload.payload.facts.gh.reason).toContain(
        'gh is not available',
      );
    }),
  );

  it(
    'slices review rows at the cap and marks the section truncated',
    withFakeGh(async () => {
      setMode('ok');
      writeJson(
        'pr-view.json',
        viewRecord({
          reviews: Array.from({ length: 201 }, (_, index) => ({
            author: { login: `user-${String(index)}` },
            state: 'COMMENTED',
            submittedAt: isoAtMinute(index),
          })),
        }),
      );
      writeJson('pr-checks.json', []);
      const output = await loadWithGh();
      expect(output.findings).toEqual([]);
      const rows = output.payload.payload.facts.gh.reviews?.rows ?? [];
      expect(rows).toHaveLength(200);
      expect(rows[0]).toMatchObject({ id: 'rev-001', author_login: 'user-0' });
      expect(rows[199]).toMatchObject({
        id: 'rev-200',
        author_login: 'user-199',
      });
      expect(output.payload.payload.budget.truncated_sections).toContain(
        'gh:reviews',
      );
    }),
  );

  it(
    'slices comment and check rows at their caps and marks both sections truncated',
    withFakeGh(async () => {
      setMode('ok');
      writeJson(
        'pr-view.json',
        viewRecord({
          comments: Array.from({ length: 301 }, (_, index) => ({
            author: { login: `commenter-${String(index)}` },
            createdAt: isoAtMinute(index),
          })),
        }),
      );
      writeJson(
        'pr-checks.json',
        Array.from({ length: 101 }, (_, index) => ({
          name: `ci/check-${String(index).padStart(3, '0')}`,
          bucket: 'pass',
          workflow: 'ci',
        })),
      );
      const output = await loadWithGh();
      expect(output.findings).toEqual([]);
      const gh = output.payload.payload.facts.gh;
      expect(gh.comments?.rows).toHaveLength(300);
      expect(gh.checks?.rows).toHaveLength(100);
      expect(output.payload.payload.budget.truncated_sections).toContain(
        'gh:comments',
      );
      expect(output.payload.payload.budget.truncated_sections).toContain(
        'gh:checks',
      );
    }),
  );

  it(
    'flags a check whose name exceeds the stored limit',
    withFakeGh(async () => {
      setMode('ok');
      writeJson('pr-view.json', viewRecord({}));
      writeJson('pr-checks.json', [
        { name: `ci/${'x'.repeat(127)}`, bucket: 'pass', workflow: 'ci' },
      ]);
      const output = await loadWithGh();
      expect(output.findings).toEqual([]);
      const rows = output.payload.payload.facts.gh.checks?.rows ?? [];
      expect(rows).toHaveLength(1);
      expect(rows[0]?.name).toHaveLength(130);
      expect(output.payload.payload.budget.truncated_sections).toContain(
        'gh:checks',
      );
    }),
  );
});
