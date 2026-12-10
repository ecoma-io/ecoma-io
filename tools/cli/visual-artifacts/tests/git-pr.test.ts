import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { gitEnv } from '@workspace/process';
import { createGitRepo } from '@workspace/test-utils';

import { canonicalize } from '../src/domain/canonical';
import {
  SOURCE_TYPE_DISALLOWED,
  WALK_EVIDENCE_COMMIT,
  WALK_EVIDENCE_LINE,
  WALK_FOCUS_DOWNGRADED,
  WALK_PAYLOAD_OVERSIZE,
  WALK_QUOTE_MISMATCH,
} from '../src/domain/codes';
import { build } from '../src/domain/build';
import {
  registerArtifactType,
  registerRenderer,
  registerSourceAdapter,
  registerValidator,
} from '../src/domain/registry';
import { prWalkthroughArtifactType } from '../src/domain/types/pr-walkthrough';
import { prWalkthroughHtmlRenderer } from '../src/renderers/pr-walkthrough-html';
import { PAYLOAD_BYTES_CAP, gitPrSourceAdapter } from '../src/sources/git-pr';
import { inlineSourceAdapter } from '../src/sources/inline';
import { htmlOutputValidator } from '../src/validators/html';

registerSourceAdapter(inlineSourceAdapter);
registerSourceAdapter(gitPrSourceAdapter);
registerArtifactType(prWalkthroughArtifactType);
registerRenderer(prWalkthroughHtmlRenderer);
registerValidator(htmlOutputValidator);

const APP_BASE = 'const name = "app";\nconst port = 3000;\nstart();\n';
const APP_HEAD = 'const name = "app";\nconst port = 4000;\nstart();\n';
const NEW_FILE = 'export const marker = 1;\nboot(marker);\n';
const PNG_BYTES = '\u0089PNG\r\n\u001a\n\u0000\u0000\u0000\rIHDR\u0000';
const COMMIT_A_SUBJECT = 'feat(walkthrough): retune the app port';
const COMMIT_B_SUBJECT = 'chore(walkthrough): rename the readme to guide';

let repo: ReturnType<typeof createGitRepo>;
let outDir: string;
let baseOid: string;
let headOid: string;
let skipHead: string;
let bigHead: string;
let deleteHead: string;
let subjectHead: string;

interface FindingLike {
  code: string;
  severity: string;
  path?: string;
  message: string;
}

interface AdapterPayload {
  pr: {
    platform: string;
    base_oid: string;
    head_oid: string;
    merge_base_oid: string;
  };
  collection: { notes: string[]; provenance: { kind: string; method: string } };
  facts: {
    diff_summary: {
      files_changed: number;
      additions: number;
      deletions: number;
      commits_count: number;
      merges_count: number;
      binary_files: number;
      renames: number;
    };
    files: {
      rows: {
        path: string;
        old_path?: string;
        status: string;
        similarity?: number;
        additions: number;
        deletions: number;
        binary: boolean;
        directory: string;
        has_hunks: boolean;
      }[];
      provenance: { kind: string; method: string };
    };
    commits: {
      rows: {
        id: string;
        oid: string;
        author_name: string;
        authored_at: string;
        subject: string;
      }[];
      provenance: { kind: string; method: string };
    };
    focus_files: {
      rows: {
        path: string;
        status: string;
        truncated: boolean;
        hunks: {
          header: string;
          lines: { t: string; o?: number; n?: number; x: string }[];
        }[];
      }[];
      provenance: { kind: string; method: string };
    };
    gh: { collected: boolean; reason: string };
  };
  interpretation: {
    executive_summary: { provenance: { kind: string; method: string } };
    open_questions?: string[];
  };
  budget: {
    payload_bytes: number;
    focus_bytes: number;
    truncated_sections: string[];
  };
}

interface AdapterSummary {
  payload: { payload: AdapterPayload };
  fingerprint: string;
  findings: FindingLike[];
}

function git(args: string[], date?: string): string {
  return execFileSync('git', args, {
    cwd: repo.dir,
    encoding: 'utf8',
    env:
      date === undefined
        ? gitEnv()
        : {
            ...gitEnv(),
            GIT_AUTHOR_DATE: date,
            GIT_COMMITTER_DATE: date,
          },
  });
}

function writeFixtureFile(path: string, content: string): void {
  const full = join(repo.dir, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function linesOf(count: number, render: (index: number) => string): string {
  return `${Array.from({ length: count }, (_, index) => render(index)).join('\n')}\n`;
}

function codeLine(prefix: string, width: number, index: number): string {
  return `${prefix}${String(index).padStart(3, '0')} = "${'x'.repeat(width)}";`;
}

function writeInterpretation(value: Record<string, unknown>): string {
  const path = join(repo.dir, `interp-${Date.now()}-${Math.random()}.json`);
  writeFileSync(path, JSON.stringify(value));
  return path;
}

async function loadAdapter(
  interpretation: Record<string, unknown>,
  ref?: { base?: string; head?: string },
): Promise<AdapterSummary> {
  const output = await gitPrSourceAdapter.load(
    {
      kind: 'git-pr',
      base: ref?.base ?? baseOid,
      head: ref?.head ?? headOid,
      interpretation: writeInterpretation(interpretation),
    },
    { workspaceRoot: repo.dir, log: () => undefined },
  );
  return output as unknown as AdapterSummary;
}

function minimalInterpretation(): Record<string, unknown> {
  return {
    interpretation_schema_version: 1,
    executive_summary: {
      text: 'A three-commit range touching the app entry, a rename and one binary asset.',
    },
  };
}

function commitOidOfSubject(subject: string): string {
  return git(['log', '--format=%H', '--grep', subject, '-n', '1']).trim();
}

beforeAll(() => {
  repo = createGitRepo({
    prefix: 'visual-artifacts-walk-git-',
    files: {
      'docs/readme.md': 'guide\n',
      'src/app.ts': APP_BASE,
    },
  });
  git(['add', '-A']);
  git(['commit', '-q', '--allow-empty', '-m', 'chore: fixture base']);
  baseOid = git(['rev-parse', 'HEAD']).trim();
  writeFixtureFile('src/app.ts', APP_HEAD);
  writeFixtureFile('src/new.ts', NEW_FILE);
  git(['add', '-A']);
  git(['commit', '-q', '-m', COMMIT_A_SUBJECT], '2026-12-01T09:00:00+00:00');
  git(['mv', 'docs/readme.md', 'docs/guide.md']);
  git(
    ['commit', '-q', '--allow-empty', '-m', COMMIT_B_SUBJECT],
    '2026-12-01T09:05:00+00:00',
  );
  writeFixtureFile('assets/logo.png', PNG_BYTES);
  git(['add', '-A']);
  git(
    ['commit', '-q', '-m', 'chore(walkthrough): add a binary logo asset'],
    '2026-12-01T09:10:00+00:00',
  );
  headOid = git(['rev-parse', 'HEAD']).trim();
  for (const [path, content] of Object.entries({
    'dist/bundle.js': linesOf(
      60,
      (index) => `console.log("bundle ${String(index)}");`,
    ),
    'node_modules/lib/index.js': linesOf(
      30,
      (index) => `module.exports.item${String(index)};`,
    ),
    'yarn.lock': linesOf(20, (index) => `# lock entry ${String(index)}`),
    'package-lock.json': linesOf(
      20,
      (index) => `{ "dependent": ${String(index)} },`,
    ),
    'snapshots/store.snap': linesOf(10, (index) => `snapshot ${String(index)}`),
    'assets/app.min.js': linesOf(10, (index) => `var a${String(index)}=1;`),
    'src/real.ts': 'const real = 1;\nexport default real;\n',
  })) {
    writeFixtureFile(path, content);
  }
  git(['add', '-A']);
  git(
    ['commit', '-q', '-m', 'chore(walkthrough): add generated assets'],
    '2026-12-01T11:00:00+00:00',
  );
  skipHead = git(['rev-parse', 'HEAD']).trim();
  for (let index = 1; index <= 20; index += 1) {
    writeFixtureFile(
      `big/set/f-${String(index).padStart(2, '0')}.ts`,
      linesOf(85, (line) => codeLine('const item', 120, line)),
    );
  }
  writeFixtureFile(
    'big/lines.ts',
    linesOf(500, (line) => `r${String(line)}=1;`),
  );
  writeFixtureFile(
    'big/wide.ts',
    linesOf(20, (line) => codeLine('const wide', 600, line)),
  );
  writeFixtureFile(
    'big/heavy.ts',
    linesOf(40, (line) => codeLine('const heavy', 460, line)),
  );
  git(['add', '-A']);
  git(
    ['commit', '-q', '-m', 'chore(walkthrough): add wide generated files'],
    '2026-12-01T12:00:00+00:00',
  );
  bigHead = git(['rev-parse', 'HEAD']).trim();
  git(['rm', '-q', 'docs/guide.md']);
  git(
    ['commit', '-q', '-m', 'chore(walkthrough): remove the renamed guide'],
    '2026-12-01T13:00:00+00:00',
  );
  deleteHead = git(['rev-parse', 'HEAD']).trim();
  git(
    [
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      `feat(walkthrough): ${'y'.repeat(231)}`,
    ],
    '2026-12-01T14:00:00+00:00',
  );
  subjectHead = git(['rev-parse', 'HEAD']).trim();
  outDir = mkdtempSync(join(tmpdir(), 'visual-artifacts-walk-out-'));
}, 60_000);

afterAll(() => {
  repo.cleanup();
  rmSync(outDir, { recursive: true, force: true });
});

describe('git-pr collector facts', () => {
  it('collects verified, derived and authored blocks from a real range', async () => {
    const output = await loadAdapter(minimalInterpretation());
    expect(output.findings).toEqual([]);
    const payload = output.payload.payload;
    expect(payload.pr.platform).toBe('none');
    expect(payload.pr.base_oid).toBe(baseOid);
    expect(payload.pr.head_oid).toBe(headOid);
    expect(payload.pr.merge_base_oid).toBe(baseOid);
    expect(payload.facts.diff_summary).toMatchObject({
      files_changed: 4,
      additions: 3,
      deletions: 1,
      commits_count: 3,
      merges_count: 0,
      binary_files: 1,
      renames: 1,
    });
    expect(payload.facts.files.rows).toEqual([
      expect.objectContaining({
        path: 'assets/logo.png',
        status: 'added',
        additions: 0,
        deletions: 0,
        binary: true,
        directory: 'assets',
        has_hunks: false,
      }),
      expect.objectContaining({
        path: 'docs/guide.md',
        old_path: 'docs/readme.md',
        status: 'renamed',
        similarity: 100,
        binary: false,
        has_hunks: false,
      }),
      expect.objectContaining({
        path: 'src/app.ts',
        status: 'modified',
        additions: 1,
        deletions: 1,
        binary: false,
        has_hunks: true,
      }),
      expect.objectContaining({
        path: 'src/new.ts',
        status: 'added',
        additions: 2,
        deletions: 0,
        has_hunks: true,
      }),
    ]);
    expect(payload.facts.files.provenance).toEqual({
      kind: 'verified',
      method: 'git-diff',
    });
    expect(payload.facts.commits.rows.map((row) => row.subject)).toEqual([
      COMMIT_A_SUBJECT,
      COMMIT_B_SUBJECT,
      'chore(walkthrough): add a binary logo asset',
    ]);
    const firstCommit = payload.facts.commits.rows[0];
    expect(firstCommit).toMatchObject({
      id: `c:${firstCommit?.oid}`,
      author_name: 'test-utils',
      authored_at: '2026-12-01T09:00:00Z',
    });
    expect(payload.facts.commits.provenance).toEqual({
      kind: 'verified',
      method: 'git-log',
    });
    const focus = payload.facts.focus_files;
    expect(focus.provenance).toEqual({
      kind: 'derived',
      method: 'diff-parse',
    });
    const appFocus = focus.rows.find((row) => row.path === 'src/app.ts');
    expect(appFocus?.hunks[0]?.header).toBe('@@ -1,3 +1,3 @@');
    expect(appFocus?.hunks[0]?.lines).toEqual([
      { t: ' ', o: 1, n: 1, x: 'const name = "app";' },
      { t: '-', o: 2, x: 'const port = 3000;' },
      { t: '+', n: 2, x: 'const port = 4000;' },
      { t: ' ', o: 3, n: 3, x: 'start();' },
    ]);
    expect(payload.facts.gh).toEqual({
      collected: false,
      reason: 'no pull request number was supplied',
    });
    expect(
      payload.collection.notes.some((note) => note.includes('at merge-base')),
    ).toBe(true);
    expect(
      payload.collection.notes.some((note) =>
        note.includes('pass --pr <number> to collect pull request facts'),
      ),
    ).toBe(true);
    expect(payload.interpretation.executive_summary).toMatchObject({
      provenance: { kind: 'authored', method: 'agent-reasoning' },
    });
    expect(payload.budget.truncated_sections).toEqual([]);
    expect(payload.budget.payload_bytes).toBeGreaterThan(0);
    expect(payload.budget.focus_bytes).toBeGreaterThan(0);
  });

  it('produces identical fingerprints for repeated loads of the same range', async () => {
    const first = await loadAdapter(minimalInterpretation());
    const second = await loadAdapter(minimalInterpretation());
    expect(second.fingerprint).toBe(first.fingerprint);
    expect(canonicalize(second.payload.payload)).toBe(
      canonicalize(first.payload.payload),
    );
  });

  it('collects an empty fact set for an empty range', async () => {
    const output = await loadAdapter(minimalInterpretation(), {
      base: headOid,
      head: headOid,
    });
    expect(output.findings).toEqual([]);
    const payload = output.payload.payload;
    expect(payload.facts.diff_summary).toMatchObject({
      files_changed: 0,
      additions: 0,
      deletions: 0,
      commits_count: 0,
      merges_count: 0,
      binary_files: 0,
      renames: 0,
    });
    expect(payload.facts.files.rows).toEqual([]);
    expect(payload.facts.commits.rows).toEqual([]);
    expect(payload.facts.focus_files.rows).toEqual([]);
  });

  it('honors focus requests and downgrades paths outside the change set', async () => {
    const output = await loadAdapter({
      ...minimalInterpretation(),
      focus_requests: [{ path: 'src/app.ts' }, { path: 'src/absent.ts' }],
    });
    const downgrade = output.findings.filter(
      (finding) => finding.code === WALK_FOCUS_DOWNGRADED,
    );
    expect(downgrade).toHaveLength(1);
    expect(downgrade[0]?.severity).toBe('warning');
    expect(downgrade[0]?.message).toContain('src/absent.ts');
    const payload = output.payload.payload;
    expect(payload.facts.focus_files.rows.map((row) => row.path)).toEqual([
      'src/app.ts',
    ]);
    expect(
      payload.collection.notes.some((note) =>
        note.includes('focus: 1 file(s) from interpretation focus_requests'),
      ),
    ).toBe(true);
    expect(
      payload.facts.files.rows.find((row) => row.path === 'src/app.ts')
        ?.has_hunks,
    ).toBe(true);
    expect(
      payload.facts.files.rows.find((row) => row.path === 'src/new.ts')
        ?.has_hunks,
    ).toBe(false);
  });

  it('rejects a base ref that does not resolve to a commit', async () => {
    await expect(
      loadAdapter(minimalInterpretation(), { base: '9'.repeat(40) }),
    ).rejects.toThrow(/git source adapter/u);
  });

  it('collects facts from a sha-256 object-format repository', async () => {
    const shaRepo = createGitRepo({
      prefix: 'visual-artifacts-walk-sha256-',
      objectFormat: 'sha256',
      files: { 'src/app.ts': APP_BASE },
    });
    try {
      shaRepo.git(['add', '-A']);
      shaRepo.git(['commit', '-q', '-m', 'chore: fixture base']);
      const shaBase = shaRepo.git(['rev-parse', 'HEAD']).trim();
      writeFileSync(join(shaRepo.dir, 'src', 'app.ts'), APP_HEAD);
      shaRepo.git(['add', '-A']);
      shaRepo.git(['commit', '-q', '-m', COMMIT_A_SUBJECT]);
      const shaHead = shaRepo.git(['rev-parse', 'HEAD']).trim();
      expect(shaBase).toMatch(/^[0-9a-f]{64}$/u);
      expect(shaHead).toMatch(/^[0-9a-f]{64}$/u);
      const interpretationPath = join(shaRepo.dir, 'interp-sha256.json');
      writeFileSync(
        interpretationPath,
        JSON.stringify(minimalInterpretation()),
      );
      const output = (await gitPrSourceAdapter.load(
        {
          kind: 'git-pr',
          base: shaBase,
          head: shaHead,
          interpretation: interpretationPath,
        },
        { workspaceRoot: shaRepo.dir, log: () => undefined },
      )) as unknown as AdapterSummary;
      expect(output.findings).toEqual([]);
      const payload = output.payload.payload;
      expect(payload.pr.base_oid).toBe(shaBase);
      expect(payload.pr.head_oid).toBe(shaHead);
      const commitRow = payload.facts.commits.rows.find(
        (row) => row.subject === COMMIT_A_SUBJECT,
      );
      expect(commitRow?.oid).toMatch(/^[0-9a-f]{64}$/u);
      expect(commitRow?.id).toBe(`c:${commitRow?.oid}`);
    } finally {
      shaRepo.cleanup();
    }
  });
});

describe('git-pr payload cap', () => {
  function withCapEnv(
    value: string,
    run: () => void | Promise<void>,
  ): () => Promise<void> {
    return async () => {
      const previous = process.env.VA_WALK_MAX_PAYLOAD_BYTES;
      process.env.VA_WALK_MAX_PAYLOAD_BYTES = value;
      try {
        await run();
      } finally {
        if (previous === undefined) {
          delete process.env.VA_WALK_MAX_PAYLOAD_BYTES;
        } else {
          process.env.VA_WALK_MAX_PAYLOAD_BYTES = previous;
        }
      }
    };
  }

  it(
    'errors on an oversize payload when the environment cap is lowered',
    withCapEnv('100', async () => {
      const output = await loadAdapter(minimalInterpretation());
      const oversize = output.findings.filter(
        (finding) => finding.code === WALK_PAYLOAD_OVERSIZE,
      );
      expect(oversize).toHaveLength(1);
      expect(oversize[0]?.severity).toBe('error');
      expect(oversize[0]?.message).toContain('VA_WALK_MAX_PAYLOAD_BYTES');
    }),
  );

  it(
    'keeps the default cap when the environment value is invalid',
    withCapEnv('not-a-number', async () => {
      const output = await loadAdapter(minimalInterpretation());
      expect(
        output.findings.filter(
          (finding) => finding.code === WALK_PAYLOAD_OVERSIZE,
        ),
      ).toEqual([]);
      expect(output.payload.payload.budget.payload_bytes).toBeLessThan(
        PAYLOAD_BYTES_CAP,
      );
    }),
  );

  it(
    'keeps the default cap when the environment value is negative',
    withCapEnv('-5', async () => {
      const output = await loadAdapter(minimalInterpretation());
      expect(
        output.findings.filter(
          (finding) => finding.code === WALK_PAYLOAD_OVERSIZE,
        ),
      ).toEqual([]);
      expect(output.payload.payload.budget.payload_bytes).toBeLessThan(
        PAYLOAD_BYTES_CAP,
      );
    }),
  );
});

describe('git-pr interpretation input', () => {
  it('rejects an interpretation file outside the workspace', async () => {
    const outside = mkdtempSync(
      join(tmpdir(), 'visual-artifacts-walk-interp-'),
    );
    const outsidePath = join(outside, 'interp.json');
    writeFileSync(outsidePath, JSON.stringify(minimalInterpretation()));
    try {
      await expect(
        gitPrSourceAdapter.load(
          {
            kind: 'git-pr',
            base: baseOid,
            head: headOid,
            interpretation: outsidePath,
          },
          { workspaceRoot: repo.dir, log: () => undefined },
        ),
      ).rejects.toThrow(/must stay inside the workspace/u);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('rejects an interpretation file that is not valid JSON', async () => {
    const badPath = join(repo.dir, 'interp-broken.json');
    writeFileSync(badPath, '{"executive_summary": ');
    await expect(
      gitPrSourceAdapter.load(
        {
          kind: 'git-pr',
          base: baseOid,
          head: headOid,
          interpretation: badPath,
        },
        { workspaceRoot: repo.dir, log: () => undefined },
      ),
    ).rejects.toThrow(/is not valid JSON/u);
  });

  it('rejects a missing interpretation file', async () => {
    const absentPath = join(repo.dir, 'interp-absent.json');
    await expect(
      gitPrSourceAdapter.load(
        {
          kind: 'git-pr',
          base: baseOid,
          head: headOid,
          interpretation: absentPath,
        },
        { workspaceRoot: repo.dir, log: () => undefined },
      ),
    ).rejects.toThrow(/cannot read interpretation file/u);
  });
});

describe('git-pr focus selection', () => {
  it('excludes vendored and generated paths from the default focus selection', async () => {
    const output = await loadAdapter(minimalInterpretation(), {
      base: headOid,
      head: skipHead,
    });
    expect(output.findings).toEqual([]);
    expect(output.payload.payload.facts.focus_files.rows).toEqual([
      expect.objectContaining({ path: 'src/real.ts' }),
    ]);
    expect(
      output.payload.payload.collection.notes.some((note) =>
        note.includes('focus: default selection, 1 file(s) by churn'),
      ),
    ).toBe(true);
    expect(
      output.payload.payload.facts.files.rows.map((row) => row.path),
    ).toEqual([
      'assets/app.min.js',
      'dist/bundle.js',
      'node_modules/lib/index.js',
      'package-lock.json',
      'snapshots/store.snap',
      'src/real.ts',
      'yarn.lock',
    ]);
  });

  it('keeps the old path context when a rename is requested as focus', async () => {
    const output = await loadAdapter({
      ...minimalInterpretation(),
      open_questions: ['What motivates renaming the readme file now?'],
      focus_requests: [{ path: 'docs/guide.md' }],
    });
    expect(output.findings).toEqual([]);
    const focusRow = output.payload.payload.facts.focus_files.rows[0];
    expect(focusRow).toMatchObject({
      path: 'docs/guide.md',
      old_path: 'docs/readme.md',
      status: 'renamed',
      truncated: false,
    });
    expect(focusRow?.hunks).toEqual([]);
    expect(
      output.payload.payload.collection.notes.some((note) =>
        note.includes('focus: 1 file(s) from interpretation focus_requests'),
      ),
    ).toBe(true);
    expect(output.payload.payload.interpretation.open_questions).toEqual([
      'What motivates renaming the readme file now?',
    ]);
  });

  it('collects deletion hunks from the old side for a deleted focus file', async () => {
    const output = await loadAdapter(
      {
        ...minimalInterpretation(),
        focus_requests: [{ path: 'docs/guide.md' }],
      },
      { base: headOid, head: deleteHead },
    );
    expect(output.findings).toEqual([]);
    const focusRow = output.payload.payload.facts.focus_files.rows[0];
    expect(focusRow).toMatchObject({
      path: 'docs/guide.md',
      status: 'deleted',
      truncated: false,
    });
    expect(focusRow?.hunks).toEqual([
      expect.objectContaining({ old_start: 1, old_lines: 1 }),
    ]);
    expect(focusRow?.hunks[0]?.lines).toEqual([{ t: '-', o: 1, x: 'guide' }]);
  });
});

describe('git-pr focus file budget', () => {
  it('caps hunk lines at four hundred per focus file', async () => {
    const output = await loadAdapter(
      {
        ...minimalInterpretation(),
        focus_requests: [{ path: 'big/lines.ts' }],
      },
      { base: headOid, head: bigHead },
    );
    const focusRow = output.payload.payload.facts.focus_files.rows[0];
    expect(focusRow?.truncated).toBe(true);
    expect(focusRow?.hunks).toHaveLength(1);
    expect(focusRow?.hunks[0]?.lines).toHaveLength(400);
    expect(output.payload.payload.budget.truncated_sections).toContain(
      'focus_files:lines',
    );
  });

  it('clips focus file lines past five hundred characters', async () => {
    const output = await loadAdapter(
      {
        ...minimalInterpretation(),
        focus_requests: [{ path: 'big/wide.ts' }],
      },
      { base: headOid, head: bigHead },
    );
    const focusRow = output.payload.payload.facts.focus_files.rows[0];
    expect(focusRow?.truncated).toBe(true);
    expect(focusRow?.hunks).toHaveLength(1);
    expect(focusRow?.hunks[0]?.lines).toHaveLength(20);
    expect(
      focusRow?.hunks[0]?.lines.every(
        (line) => line.x.length === 500 && line.x.endsWith('...'),
      ),
    ).toBe(true);
    const sections = output.payload.payload.budget.truncated_sections;
    expect(sections).toContain('focus_files:lines');
    expect(sections).not.toContain('focus_files:bytes');
  });

  it('drops whole hunks when one focus file exceeds its byte budget', async () => {
    const output = await loadAdapter(
      {
        ...minimalInterpretation(),
        focus_requests: [{ path: 'big/heavy.ts' }],
      },
      { base: headOid, head: bigHead },
    );
    const focusRow = output.payload.payload.facts.focus_files.rows[0];
    expect(focusRow?.truncated).toBe(true);
    expect(focusRow?.hunks).toEqual([]);
    expect(
      output.payload.payload.facts.files.rows.find(
        (row) => row.path === 'big/heavy.ts',
      )?.has_hunks,
    ).toBe(false);
    expect(output.payload.payload.budget.truncated_sections).toContain(
      'focus_files:bytes',
    );
  });

  it('strips hunks from later focus files past the total byte budget', async () => {
    const requestedPaths = Array.from({ length: 20 }, (_, index) => {
      return `big/set/f-${String(index + 1).padStart(2, '0')}.ts`;
    });
    const output = await loadAdapter(
      {
        ...minimalInterpretation(),
        focus_requests: requestedPaths.map((path) => ({ path })),
      },
      { base: headOid, head: bigHead },
    );
    const focusRows = output.payload.payload.facts.focus_files.rows;
    expect(focusRows).toHaveLength(20);
    expect(focusRows[0]).toMatchObject({
      path: 'big/set/f-01.ts',
      truncated: false,
    });
    expect(focusRows[0]?.hunks).toHaveLength(1);
    expect(
      focusRows.some((row) => row.hunks.length === 0 && row.truncated),
    ).toBe(true);
    const budget = output.payload.payload.budget;
    expect(budget.focus_bytes).toBeGreaterThan(200_000);
    expect(budget.focus_bytes).toBeLessThan(264_000);
    expect(budget.truncated_sections).toContain('focus_files:bytes');
  });
});

describe('git-pr commit rows', () => {
  it('clips an oversized commit subject and marks the section truncated', async () => {
    const output = await loadAdapter(minimalInterpretation(), {
      base: headOid,
      head: subjectHead,
    });
    const rows = output.payload.payload.facts.commits.rows;
    const longRow = rows.find((row) => row.subject.length === 200);
    expect(longRow?.subject).toMatch(/^feat\(walkthrough\): y+\.\.\.$/u);
    expect(longRow?.subject.endsWith('...')).toBe(true);
    expect(longRow?.id).toBe(`c:${String(longRow?.oid)}`);
    expect(output.payload.payload.budget.truncated_sections).toContain(
      'commits',
    );
  });
});

async function buildWithInterpretation(
  interpretation: Record<string, unknown>,
  name: string,
): Promise<Awaited<ReturnType<typeof build>>> {
  const sourcePath = join(repo.dir, `${name}-interp.json`);
  writeFileSync(sourcePath, JSON.stringify(interpretation));
  return build({
    sourceRef: {
      kind: 'git-pr',
      base: baseOid,
      head: headOid,
      interpretation: sourcePath,
    },
    outputPath: join(outDir, `${name}.html`),
    formatId: 'html',
    createdAtIso: '2026-12-10T10:00:00.000Z',
    context: { workspaceRoot: repo.dir, log: () => undefined },
  });
}

function happyInterpretation(): Record<string, unknown> {
  const oidA = commitOidOfSubject(COMMIT_A_SUBJECT);
  return {
    interpretation_schema_version: 1,
    title: 'Walkthrough: retune the app port',
    executive_summary: {
      text: 'The range retunes the app port, renames one doc and adds a binary asset; the code churn is two lines.',
      risk_level: 'low',
      fact_refs: ['f:src/app.ts', `c:${oidA}`],
    },
    narrative: [
      {
        commit_oids: [oidA],
        text: 'The port change is the whole functional story of this commit.',
        quote: COMMIT_A_SUBJECT,
        evidence: [{ kind: 'commit', oid: oidA }],
      },
    ],
    walkthrough: [
      {
        step: 1,
        title: 'Read the port change',
        text: 'The single modified line in app.ts carries the change.',
        paths: ['src/app.ts'],
      },
    ],
    findings: [
      {
        id: 'F-001',
        title: 'Binary asset lacks provenance',
        detail: 'The logo asset lands without a source reference in the repo.',
        severity: 'minor',
        confidence: 'medium',
        status: 'open',
        evidence: [{ kind: 'diff_hunk', path: 'src/app.ts', hunk_index: 0 }],
      },
    ],
  };
}

describe('git-pr build gate', () => {
  it('builds and validates a walkthrough artifact from the fixture range', async () => {
    const summary = await buildWithInterpretation(
      happyInterpretation(),
      'happy',
    );
    expect(summary.written).toBe(true);
    expect(summary.findings).toEqual([]);
    const sidecar = JSON.parse(
      readFileSync(join(outDir, 'happy.html.va.json'), 'utf8'),
    ) as {
      artifact_type: string;
      payload_schema_version: number;
      sources: { source_type: string }[];
      formats: { format_id: string; validated: boolean }[];
    };
    expect(sidecar.artifact_type).toBe('pr-walkthrough');
    expect(sidecar.payload_schema_version).toBe(1);
    expect(sidecar.sources).toEqual([
      expect.objectContaining({ source_type: 'git-pr' }),
    ]);
    expect(sidecar.formats).toEqual([
      expect.objectContaining({ format_id: 'html', validated: true }),
    ]);
    const html = readFileSync(join(outDir, 'happy.html'), 'utf8');
    expect(html).toContain('<title>Walkthrough: retune the app port</title>');
  });

  it('fails the build when cited commit evidence is absent from the repo', async () => {
    const interpretation = happyInterpretation();
    interpretation.executive_summary = {
      text: 'The range retunes the app port, renames one doc and adds a binary asset; the code churn is two lines.',
      evidence: [{ kind: 'commit', oid: '9'.repeat(40) }],
    };
    const summary = await buildWithInterpretation(interpretation, 'bad-commit');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      WALK_EVIDENCE_COMMIT,
    ]);
    expect(existsSync(join(outDir, 'bad-commit.html'))).toBe(false);
  });

  it('fails the build when a narrative quote is not verbatim', async () => {
    const interpretation = happyInterpretation();
    interpretation.narrative = [
      {
        commit_oids: [commitOidOfSubject(COMMIT_A_SUBJECT)],
        text: 'The port change is the whole functional story of this commit.',
        quote: 'this sentence is not in the commit message',
        evidence: [
          { kind: 'commit', oid: commitOidOfSubject(COMMIT_A_SUBJECT) },
        ],
      },
    ];
    const summary = await buildWithInterpretation(interpretation, 'bad-quote');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      WALK_QUOTE_MISMATCH,
    ]);
    expect(summary.findings[0]?.severity).toBe('error');
  });

  it('fails the build when a cited line range misses the embedded hunks', async () => {
    const interpretation = happyInterpretation();
    interpretation.findings = [
      {
        id: 'F-001',
        title: 'Cited range sits past the change',
        detail: 'The cited line range does not intersect the embedded hunk.',
        severity: 'minor',
        confidence: 'medium',
        status: 'open',
        evidence: [
          {
            kind: 'file',
            path: 'src/app.ts',
            revision: 'head',
            oid: headOid,
            line_start: 900,
            line_end: 950,
          },
        ],
      },
    ];
    const summary = await buildWithInterpretation(interpretation, 'bad-lines');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      WALK_EVIDENCE_LINE,
    ]);
    expect(summary.findings[0]?.severity).toBe('error');
    expect(existsSync(join(outDir, 'bad-lines.html'))).toBe(false);
  });

  it('rejects an inline source wrapper with the source type gate', async () => {
    const sourcePath = join(outDir, 'inline-wrapper.json');
    writeFileSync(
      sourcePath,
      JSON.stringify({
        schema_version: 1,
        artifact_type: 'pr-walkthrough',
        payload: prWalkthroughArtifactType.fixtures[0],
      }),
    );
    const summary = await build({
      sourceRef: { kind: 'inline', path: sourcePath },
      outputPath: join(outDir, 'inline.html'),
      formatId: 'html',
      createdAtIso: '2026-12-10T10:00:00.000Z',
      context: { workspaceRoot: repo.dir, log: () => undefined },
    });
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      SOURCE_TYPE_DISALLOWED,
    ]);
    expect(summary.findings[0]?.message).toContain('git-pr');
    expect(existsSync(join(outDir, 'inline.html'))).toBe(false);
  });
});

describe('git-pr file row truncation', () => {
  it('registers truncated file rows in the budget and the collection notes', async () => {
    const bulkRepo = createGitRepo({
      prefix: 'visual-artifacts-walk-bulk-',
      files: { 'seed.txt': 'seed\n' },
      initialCommit: true,
    });
    try {
      const bulkBase = bulkRepo.git(['rev-parse', 'HEAD']).trim();
      const bulkDir = join(bulkRepo.dir, 'bulk');
      mkdirSync(bulkDir);
      for (let index = 0; index < 3001; index += 1) {
        writeFileSync(
          join(bulkDir, `file-${String(index).padStart(4, '0')}.txt`),
          `${index}\n`,
        );
      }
      bulkRepo.git(['add', '-A']);
      bulkRepo.git(['commit', '-q', '-m', 'chore: bulk fixture']);
      const bulkHead = bulkRepo.git(['rev-parse', 'HEAD']).trim();
      const interpretationPath = join(bulkRepo.dir, 'interpretation.json');
      writeFileSync(
        interpretationPath,
        JSON.stringify(minimalInterpretation()),
      );
      const output = (await gitPrSourceAdapter.load(
        {
          kind: 'git-pr',
          base: bulkBase,
          head: bulkHead,
          interpretation: interpretationPath,
        },
        { workspaceRoot: bulkRepo.dir, log: () => undefined },
      )) as unknown as AdapterSummary;
      expect(
        output.findings.some((finding) => finding.severity === 'error'),
      ).toBe(false);
      const payload = output.payload.payload;
      expect(payload.facts.files.rows).toHaveLength(3000);
      expect(payload.facts.files.rows[0]?.path).toBe('bulk/file-0000.txt');
      expect(payload.budget.truncated_sections).toContain('files');
      expect(
        payload.collection.notes.some((note) =>
          note.includes('facts were truncated in: files'),
        ),
      ).toBe(true);
    } finally {
      bulkRepo.cleanup();
    }
  }, 120_000);
});
