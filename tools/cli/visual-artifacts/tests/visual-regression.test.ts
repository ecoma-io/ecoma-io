import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { gitEnv } from '@workspace/process';
import { createGitRepo } from '@workspace/test-utils';

import { UI_FOUNDATION_TOKENS_PATH } from '../src/sources/ui-foundation';
import { bundledCliPath } from './helpers/cli-bundle';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
const HARNESS_SCRIPT = join(
  WORKSPACE_ROOT,
  'tools/cli/visual-artifacts/scripts/visual-regression.mjs',
);
const SNAPSHOTS_DIR = join(
  WORKSPACE_ROOT,
  'tools/cli/visual-artifacts/tests/.snapshots',
);
const CLI_ENTRY = join(WORKSPACE_ROOT, 'tools/cli/visual-artifacts/index.ts');
const TSCONFIG = join(WORKSPACE_ROOT, 'tsconfig.json');
const INLINE_FIXTURE_TYPES = [
  'security-report',
  'research-report',
  'investigation-report',
  'lesson',
  'architecture-map',
  'accessibility-review',
  'feature-design',
] as const;

interface FamilyCase {
  type: string;
  artifact: string;
  caseName: string;
  h1Count: number;
  requireH1: boolean;
}

const NEW_FAMILY_CASES: FamilyCase[] = [
  {
    type: 'security-report',
    artifact: 'security-report.html',
    caseName: 'security-report-fixture',
    h1Count: 1,
    requireH1: true,
  },
  {
    type: 'research-report',
    artifact: 'research-report.html',
    caseName: 'research-report-fixture',
    h1Count: 1,
    requireH1: true,
  },
  {
    type: 'investigation-report',
    artifact: 'investigation-report.html',
    caseName: 'investigation-report-fixture',
    h1Count: 1,
    requireH1: true,
  },
  {
    type: 'lesson',
    artifact: 'lesson.html',
    caseName: 'lesson-fixture',
    h1Count: 1,
    requireH1: false,
  },
  {
    type: 'architecture-map',
    artifact: 'architecture-map.html',
    caseName: 'architecture-map-fixture',
    h1Count: 0,
    requireH1: false,
  },
  {
    type: 'accessibility-review',
    artifact: 'accessibility-review.html',
    caseName: 'accessibility-review-fixture',
    h1Count: 1,
    requireH1: false,
  },
  {
    type: 'feature-design',
    artifact: 'feature-design.html',
    caseName: 'feature-design-fixture',
    h1Count: 1,
    requireH1: false,
  },
  {
    type: 'pr-walkthrough',
    artifact: 'pr-walkthrough.html',
    caseName: 'pr-walkthrough-fixture',
    h1Count: 1,
    requireH1: true,
  },
];
const MAP_SOURCE_FIXTURE = join(
  import.meta.dirname,
  './.fixtures/codebase-map.source.fixture',
);
const REPORT_SOURCE_FIXTURE = join(
  import.meta.dirname,
  './.fixtures/report.source.fixture',
);
const TOKENS_CSS_PATH = join(WORKSPACE_ROOT, UI_FOUNDATION_TOKENS_PATH);
const ALLOW_NO_BROWSER_ENV = 'VA_VISUAL_HARNESS_ALLOW_NO_BROWSER';
const HOOK_TIMEOUT_MS = 240_000;

interface CommandResult {
  status: number;
  stdout: string;
  stderr: string;
}

interface GoldenManifest {
  case: string;
  artifact: string;
  viewport: { width: number; height: number; deviceScaleFactor: number };
  fullPage: boolean;
  png: { bytes: number; sha256: string; width: number; height: number };
  browser: { chromium: string };
  tolerance: { channelTolerance: number; maxDiffRatio: number };
}

interface ScreenshotReport {
  action: 'compared' | 'written';
  goldenPath: string;
  goldenSha256?: string;
  actualSha256?: string;
  pass?: boolean;
  totalPixels?: number;
  diffPixels?: number;
  diffRatio?: number;
  maxChannelDelta?: number;
  channelTolerance?: number;
  maxDiffRatio?: number;
  diffBounds?: { x: number; y: number; width: number; height: number } | null;
  externalRequests?: string[];
  scriptErrors?: string[];
  manifest?: GoldenManifest;
}

interface AccessibilityReport {
  artifactType: string | null;
  browserVersion: string;
  checks: {
    keyboardReachability: {
      candidates: number;
      reached: number;
      unreachable: number[];
    };
    focusVisibility: { checked: number; invisible: number[] };
    headings: {
      count: number;
      h1Count: number;
      levels: number[];
      requireH1: boolean;
    };
    aria: { violations: number };
    contrast: { violations: number };
  };
  violations: { severity: string; check: string; message: string }[];
  advisories: { severity: string; check: string; message: string }[];
}

interface SkipContext {
  skip(condition: boolean, note?: string): void;
}

let workspace = '';
let browserAvailable = false;
let browserProbeError = '';
let tokensAvailable = false;
let walkthroughRepo: ReturnType<typeof createGitRepo> | undefined;
let walkthroughBaseOid = '';
let walkthroughCommitAOid = '';
let walkthroughHeadOid = '';

function runCommand(command: string, args: string[]): CommandResult {
  const result = spawnSync(command, args, {
    cwd: WORKSPACE_ROOT,
    encoding: 'utf-8',
  });
  return {
    status: result.status ?? -1,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function runHarness(args: string[]): CommandResult {
  return runCommand(process.execPath, [HARNESS_SCRIPT, ...args]);
}

function buildArtifact(source: string, out: string): CommandResult {
  return runCommand(process.execPath, [
    bundledCliPath(CLI_ENTRY),
    'build',
    source,
    '--out',
    out,
  ]);
}

function runCommandIn(
  cwd: string,
  command: string,
  args: string[],
): CommandResult {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf-8',
  });
  return {
    status: result.status ?? -1,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function gitIn(dir: string, args: string[], date?: string): string {
  const result = spawnSync('git', args, {
    cwd: dir,
    encoding: 'utf-8',
    env:
      date === undefined
        ? gitEnv()
        : { ...gitEnv(), GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
  return result.stdout;
}

function walkthroughInterpretation(): Record<string, unknown> {
  const commitA = walkthroughCommitAOid;
  const head = walkthroughHeadOid;
  return {
    interpretation_schema_version: 1,
    title: 'Walkthrough: retune the app port',
    executive_summary: {
      text: 'The range retunes the app port from 3000 to 4000, adds a health probe module and documents the probe; the code churn is three added lines and one modified line.',
      risk_level: 'low',
      fact_refs: ['f:src/app.ts', `c:${commitA}`],
    },
    narrative: [
      {
        commit_oids: [commitA],
        text: 'The port retune is the functional core of the range; the health probe rides along in the same commit.',
        quote: 'feat(walkthrough): retune the app port',
        evidence: [{ kind: 'commit', oid: commitA }],
      },
      {
        commit_oids: [head],
        text: 'The documentation commit records how to verify the new port with the probe.',
        quote: 'docs(walkthrough): note the health probe',
        evidence: [{ kind: 'commit', oid: head }],
      },
    ],
    file_intents: [
      {
        path: 'src/app.ts',
        intent: 'Carries the single functional change of the range.',
        evidence: [{ kind: 'diff_hunk', path: 'src/app.ts', hunk_index: 0 }],
      },
      {
        path: 'src/health.ts',
        intent: 'Adds the probe that verifies the retuned port.',
      },
    ],
    walkthrough: [
      {
        step: 1,
        title: 'Read the port change',
        text: 'The single modified line in app.ts carries the whole functional change.',
        paths: ['src/app.ts'],
      },
      {
        step: 2,
        title: 'Check the probe',
        text: 'health.ts exports the probe used to verify the retuned port.',
        paths: ['src/health.ts'],
      },
      {
        step: 3,
        title: 'Confirm the docs',
        text: 'The readme now describes the probe.',
        paths: ['docs/readme.md'],
      },
    ],
    findings: [
      {
        id: 'F-001',
        title: 'Health probe lacks an assertion',
        detail:
          'The probe returns a constant string and never exercises the port binding.',
        severity: 'minor',
        confidence: 'medium',
        status: 'open',
        areas: ['tests'],
        evidence: [
          {
            kind: 'file',
            path: 'src/health.ts',
            revision: 'head',
            oid: head,
            line_start: 1,
            line_end: 1,
          },
        ],
      },
    ],
    risk: {
      overall: 'low',
      areas: [
        {
          area: 'compatibility',
          level: 'low',
          text: 'A port change can break consumers that assume 3000; no consumer exists in this repository.',
          evidence: [
            {
              kind: 'file',
              path: 'src/app.ts',
              revision: 'head',
              oid: head,
              line_start: 2,
              line_end: 2,
            },
          ],
        },
      ],
      regression_analysis:
        'No tests exist in the fixture repository, so regressions would surface only at runtime.',
      rollback_notes: 'Reverting the range restores port 3000.',
      evidence: [{ kind: 'commit', oid: commitA }],
    },
    verification: {
      commands: [
        {
          name: 'node -e "require(\'./src/health.ts\')"',
          exit_code: 1,
          note: 'The probe is TypeScript and is not runnable directly with node; verification is structural, not executed.',
        },
      ],
      not_reviewed: ['No automated tests exist in the fixture repository.'],
    },
    open_questions: [
      'Should the probe bind the port instead of returning a constant?',
    ],
  };
}

function artifactPath(name: string): string {
  return join(workspace, name);
}

function requireBrowser(ctx: SkipContext): void {
  if (browserAvailable) {
    return;
  }
  const note = `headless chromium is unavailable (${browserProbeError || 'no error captured'})`;
  if (process.env[ALLOW_NO_BROWSER_ENV] === '1') {
    ctx.skip(
      true,
      `${note}; set ${ALLOW_NO_BROWSER_ENV}=1 to run this suite after installing the browser`,
    );
  }
  throw new Error(
    `${note}; run 'pnpm exec playwright install chromium' to install it, or set ${ALLOW_NO_BROWSER_ENV}=1 to skip the visual harness suite`,
  );
}

function requireTokens(ctx: SkipContext): void {
  ctx.skip(
    !tokensAvailable,
    `ui-foundation tokens file is missing at ${TOKENS_CSS_PATH}`,
  );
}

function buildMutation(
  sourceName: string,
  targetName: string,
  mutations: [string, string][],
): string {
  const original = readFileSync(artifactPath(sourceName), 'utf-8');
  let mutated = original;
  for (const [pattern, replacement] of mutations) {
    mutated = mutated.replace(pattern, replacement);
  }
  expect(
    mutated,
    `mutation for ${targetName} did not change the artifact`,
  ).not.toBe(original);
  writeFileSync(artifactPath(targetName), mutated);
  return artifactPath(targetName);
}

beforeAll(() => {
  workspace = mkdtempSync(join(tmpdir(), 'visual-artifacts-visual-'));
  writeFileSync(
    artifactPath('map.json'),
    readFileSync(MAP_SOURCE_FIXTURE, 'utf-8'),
  );
  writeFileSync(
    artifactPath('report.json'),
    readFileSync(REPORT_SOURCE_FIXTURE, 'utf-8'),
  );
  tokensAvailable = existsSync(TOKENS_CSS_PATH);
  for (const [source, out] of [
    ['map.json', 'map.html'],
    ['report.json', 'report.html'],
  ] as const) {
    const built = buildArtifact(artifactPath(source), artifactPath(out));
    if (built.status !== 0) {
      throw new Error(
        `fixture build failed for ${out} (exit ${built.status}): ${built.stderr}`,
      );
    }
  }
  for (const name of INLINE_FIXTURE_TYPES) {
    writeFileSync(
      artifactPath(`${name}.json`),
      readFileSync(
        join(import.meta.dirname, `./.fixtures/${name}.source.fixture`),
        'utf-8',
      ),
    );
  }
  for (const name of INLINE_FIXTURE_TYPES) {
    const built = buildArtifact(
      artifactPath(`${name}.json`),
      artifactPath(`${name}.html`),
    );
    if (built.status !== 0) {
      throw new Error(
        `fixture build failed for ${name}.html (exit ${built.status}): ${built.stderr}`,
      );
    }
  }
  if (tokensAvailable) {
    const built = runCommand(process.execPath, [
      bundledCliPath(CLI_ENTRY),
      'build',
      '--source-type',
      'ui-foundation',
      '--out',
      artifactPath('tokens.html'),
    ]);
    if (built.status !== 0) {
      throw new Error(
        `design-tokens fixture build failed (exit ${built.status}): ${built.stderr}`,
      );
    }
  }
  walkthroughRepo = createGitRepo({
    prefix: 'visual-artifacts-wqa-walk-',
    files: {
      'src/app.ts': 'const name = "app";\nconst port = 3000;\nstart();\n',
      'docs/readme.md': 'guide\n',
    },
    objectFormat: 'sha1',
  });
  const repoDir = walkthroughRepo.dir;
  gitIn(repoDir, ['add', '-A'], '2026-12-01T08:00:00+00:00');
  gitIn(
    repoDir,
    ['commit', '-q', '-m', 'chore: fixture base'],
    '2026-12-01T08:00:00+00:00',
  );
  walkthroughBaseOid = gitIn(repoDir, ['rev-parse', 'HEAD']).trim();
  writeFileSync(
    join(repoDir, 'src', 'app.ts'),
    'const name = "app";\nconst port = 4000;\nstart();\n',
  );
  writeFileSync(
    join(repoDir, 'src', 'health.ts'),
    'export const check = () => "ok";\n',
  );
  gitIn(repoDir, ['add', '-A'], '2026-12-01T09:00:00+00:00');
  gitIn(
    repoDir,
    ['commit', '-q', '-m', 'feat(walkthrough): retune the app port'],
    '2026-12-01T09:00:00+00:00',
  );
  walkthroughCommitAOid = gitIn(repoDir, ['rev-parse', 'HEAD']).trim();
  writeFileSync(
    join(repoDir, 'docs', 'readme.md'),
    'guide\n\nDescribes the health probe.\n',
  );
  gitIn(repoDir, ['add', '-A'], '2026-12-01T09:05:00+00:00');
  gitIn(
    repoDir,
    ['commit', '-q', '-m', 'docs(walkthrough): note the health probe'],
    '2026-12-01T09:05:00+00:00',
  );
  walkthroughHeadOid = gitIn(repoDir, ['rev-parse', 'HEAD']).trim();
  writeFileSync(
    join(repoDir, 'interpretation.json'),
    JSON.stringify(walkthroughInterpretation()),
  );
  const walkthroughBuild = runCommandIn(repoDir, process.execPath, [
    bundledCliPath(CLI_ENTRY, TSCONFIG),
    'build',
    '--source-type',
    'git-pr',
    '--base',
    walkthroughBaseOid,
    '--head',
    walkthroughHeadOid,
    '--interpretation',
    join(repoDir, 'interpretation.json'),
    '--out',
    artifactPath('pr-walkthrough.html'),
  ]);
  if (walkthroughBuild.status !== 0) {
    throw new Error(
      `pr-walkthrough fixture build failed (exit ${walkthroughBuild.status}): ${walkthroughBuild.stderr}`,
    );
  }
  const probe = runHarness([
    'screenshot',
    artifactPath('report.html'),
    '--snapshots-dir',
    artifactPath('probe'),
    '--update',
    '--json',
  ]);
  browserAvailable = probe.status === 0;
  browserProbeError = probe.stderr.trim();
}, HOOK_TIMEOUT_MS);

afterAll(() => {
  walkthroughRepo?.cleanup();
  rmSync(workspace, { recursive: true, force: true });
});

describe('visual regression screenshot harness', () => {
  it('matches the committed report golden on a fresh capture of the same fixture', (ctx) => {
    requireBrowser(ctx);
    const result = runHarness([
      'screenshot',
      artifactPath('report.html'),
      '--case',
      'report-fixture',
      '--json',
    ]);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout) as ScreenshotReport;
    expect(report.action).toBe('compared');
    expect(report.pass).toBe(true);
    expect(report.diffPixels).toBe(0);
    expect(report.maxChannelDelta).toBeLessThanOrEqual(8);
    expect(report.externalRequests).toEqual([]);
    expect(report.scriptErrors).toEqual([]);
  });

  it('matches the committed codebase-map golden on a fresh capture of the same fixture', (ctx) => {
    requireBrowser(ctx);
    const result = runHarness([
      'screenshot',
      artifactPath('map.html'),
      '--case',
      'codebase-map-fixture',
      '--json',
    ]);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout) as ScreenshotReport;
    expect(report.action).toBe('compared');
    expect(report.pass).toBe(true);
    expect(report.diffPixels).toBe(0);
    expect(report.maxChannelDelta).toBeLessThanOrEqual(8);
    expect(report.externalRequests).toEqual([]);
    expect(report.scriptErrors).toEqual([]);
  });

  it('matches the committed design-tokens golden on a fresh capture of the same source', (ctx) => {
    requireBrowser(ctx);
    requireTokens(ctx);
    const result = runHarness([
      'screenshot',
      artifactPath('tokens.html'),
      '--case',
      'design-tokens-fixture',
      '--json',
    ]);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout) as ScreenshotReport;
    expect(report.action).toBe('compared');
    expect(report.pass).toBe(true);
    expect(report.diffPixels).toBe(0);
    expect(report.maxChannelDelta).toBeLessThanOrEqual(8);
    expect(report.externalRequests).toEqual([]);
    expect(report.scriptErrors).toEqual([]);
  });

  it('reports visual drift with a nonzero exit when the rendered artifact changes', (ctx) => {
    requireBrowser(ctx);
    const drifted = buildMutation('report.html', 'report-drift.html', [
      [
        '</head>',
        '<style>body { background: #102030 !important; }</style></head>',
      ],
    ]);
    const result = runHarness([
      'screenshot',
      drifted,
      '--case',
      'report-fixture',
      '--json',
    ]);
    expect(result.status, result.stdout).toBe(1);
    const report = JSON.parse(result.stdout) as ScreenshotReport;
    expect(report.action).toBe('compared');
    expect(report.pass).toBe(false);
    expect(report.diffPixels).toBeGreaterThan(0);
    expect(report.diffRatio).toBeGreaterThan(0);
    expect(report.diffBounds).not.toBeNull();
  });

  it('rewrites a golden and manifest with --update and passes the subsequent compare', (ctx) => {
    requireBrowser(ctx);
    const goldensDir = artifactPath('goldens');
    const written = runHarness([
      'screenshot',
      artifactPath('map.html'),
      '--case',
      'map-golden',
      '--snapshots-dir',
      goldensDir,
      '--update',
      '--json',
    ]);
    expect(written.status, written.stderr).toBe(0);
    const writeReport = JSON.parse(written.stdout) as ScreenshotReport;
    expect(writeReport.action).toBe('written');
    expect(writeReport.goldenPath).toBe(join(goldensDir, 'map-golden.png'));
    expect(existsSync(writeReport.goldenPath)).toBe(true);
    const manifestPath = join(goldensDir, 'map-golden.json');
    expect(existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(
      readFileSync(manifestPath, 'utf-8'),
    ) as GoldenManifest;
    expect(manifest.case).toBe('map-golden');
    expect(manifest.viewport).toEqual({
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
    });
    expect(manifest.fullPage).toBe(false);
    expect(manifest.png.width).toBe(1440);
    expect(manifest.png.height).toBe(900);
    expect(manifest.png.sha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(manifest.tolerance).toEqual({
      channelTolerance: 8,
      maxDiffRatio: 0.001,
    });
    const compared = runHarness([
      'screenshot',
      artifactPath('map.html'),
      '--case',
      'map-golden',
      '--snapshots-dir',
      goldensDir,
      '--json',
    ]);
    expect(compared.status, compared.stderr).toBe(0);
    const compareReport = JSON.parse(compared.stdout) as ScreenshotReport;
    expect(compareReport.action).toBe('compared');
    expect(compareReport.pass).toBe(true);
    expect(compareReport.actualSha256).toBe(manifest.png.sha256);
    expect(compareReport.goldenSha256).toBe(manifest.png.sha256);
  });

  it('exits 2 with guidance when the golden is missing and --update is absent', (ctx) => {
    requireBrowser(ctx);
    const result = runHarness([
      'screenshot',
      artifactPath('map.html'),
      '--case',
      'absent-golden',
      '--snapshots-dir',
      artifactPath('empty'),
      '--json',
    ]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('golden missing');
    expect(result.stderr).toContain('--update');
  });

  for (const expected of NEW_FAMILY_CASES) {
    it(`matches the committed ${expected.caseName} golden on a fresh capture of the same fixture`, (ctx) => {
      requireBrowser(ctx);
      const result = runHarness([
        'screenshot',
        artifactPath(expected.artifact),
        '--case',
        expected.caseName,
        '--json',
      ]);
      expect(result.status, result.stderr).toBe(0);
      const report = JSON.parse(result.stdout) as ScreenshotReport;
      expect(report.action).toBe('compared');
      expect(report.pass).toBe(true);
      expect(report.diffPixels).toBe(0);
      expect(report.maxChannelDelta).toBeLessThanOrEqual(8);
      expect(report.externalRequests).toEqual([]);
      expect(report.scriptErrors).toEqual([]);
    });
  }
});

describe('accessibility audit harness', () => {
  it('audits the report artifact with zero violations and one h1', (ctx) => {
    requireBrowser(ctx);
    const result = runHarness(['a11y', artifactPath('report.html'), '--json']);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout) as AccessibilityReport;
    expect(report.artifactType).toBe('report');
    expect(report.violations).toEqual([]);
    expect(report.checks.keyboardReachability.candidates).toBeGreaterThan(0);
    expect(report.checks.keyboardReachability.reached).toBe(
      report.checks.keyboardReachability.candidates,
    );
    expect(report.checks.focusVisibility.checked).toBeGreaterThan(0);
    expect(report.checks.focusVisibility.invisible).toEqual([]);
    expect(report.checks.headings.requireH1).toBe(true);
    expect(report.checks.headings.h1Count).toBe(1);
    expect(report.checks.aria.violations).toBe(0);
    expect(report.checks.contrast.violations).toBe(0);
  });

  it('audits the codebase-map artifact with zero violations and every control keyboard reachable', (ctx) => {
    requireBrowser(ctx);
    const result = runHarness(['a11y', artifactPath('map.html'), '--json']);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout) as AccessibilityReport;
    expect(report.artifactType).toBe('codebase-map');
    expect(report.violations).toEqual([]);
    expect(report.checks.keyboardReachability.candidates).toBeGreaterThan(0);
    expect(report.checks.keyboardReachability.reached).toBe(
      report.checks.keyboardReachability.candidates,
    );
    expect(report.checks.focusVisibility.checked).toBeGreaterThan(0);
    expect(report.checks.headings.requireH1).toBe(false);
    expect(report.checks.aria.violations).toBe(0);
    expect(report.checks.contrast.violations).toBe(0);
  });

  it('audits the design-tokens artifact with zero violations', (ctx) => {
    requireBrowser(ctx);
    requireTokens(ctx);
    const result = runHarness(['a11y', artifactPath('tokens.html'), '--json']);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout) as AccessibilityReport;
    expect(report.artifactType).toBe('design-tokens');
    expect(report.violations).toEqual([]);
    expect(report.checks.keyboardReachability.reached).toBe(
      report.checks.keyboardReachability.candidates,
    );
    expect(report.checks.headings.requireH1).toBe(true);
    expect(report.checks.headings.h1Count).toBe(1);
    expect(report.checks.aria.violations).toBe(0);
    expect(report.checks.contrast.violations).toBe(0);
  });

  it('fails when keyboard focus produces no visible indicator', (ctx) => {
    requireBrowser(ctx);
    const mutated = buildMutation('report.html', 'report-no-focus.html', [
      ['</head>', '<style>* { outline: none !important; }</style></head>'],
    ]);
    const result = runHarness(['a11y', mutated, '--json']);
    expect(result.status, result.stdout).toBe(1);
    const report = JSON.parse(result.stdout) as AccessibilityReport;
    expect(report.checks.focusVisibility.invisible.length).toBeGreaterThan(0);
    expect(
      report.violations.some(
        (violation) => violation.check === 'focus visibility',
      ),
    ).toBe(true);
  });

  it('fails when a clickable element lacks role or button semantics', (ctx) => {
    requireBrowser(ctx);
    const mutated = buildMutation('report.html', 'report-clickable-div.html', [
      [
        '</head>',
        '<style>.va-audit-clickable { cursor: pointer; }</style></head>',
      ],
      [
        '</body>',
        '<div class="va-audit-clickable">bare clickable div</div></body>',
      ],
    ]);
    const result = runHarness(['a11y', mutated, '--json']);
    expect(result.status, result.stdout).toBe(1);
    const report = JSON.parse(result.stdout) as AccessibilityReport;
    expect(report.checks.aria.violations).toBeGreaterThan(0);
    expect(
      report.violations.some(
        (violation) =>
          violation.check === 'aria semantics' &&
          violation.message.includes('clickable element without role'),
      ),
    ).toBe(true);
  });

  it('fails when key text contrast falls below 4.5 to 1', (ctx) => {
    requireBrowser(ctx);
    const mutated = buildMutation('report.html', 'report-low-contrast.html', [
      [
        '</head>',
        '<style>.va-stats { color: #cbd5e1 !important; }</style></head>',
      ],
    ]);
    const result = runHarness(['a11y', mutated, '--json']);
    expect(result.status, result.stdout).toBe(1);
    const report = JSON.parse(result.stdout) as AccessibilityReport;
    expect(report.checks.contrast.violations).toBeGreaterThan(0);
    expect(
      report.violations.some(
        (violation) =>
          violation.check === 'color contrast' &&
          violation.message.includes('ratio'),
      ),
    ).toBe(true);
  });

  it('fails when a document-like artifact has no h1 heading', (ctx) => {
    requireBrowser(ctx);
    const mutated = buildMutation('report.html', 'report-no-h1.html', [
      ["document.createElement('h1')", "document.createElement('div')"],
    ]);
    const result = runHarness(['a11y', mutated, '--json']);
    expect(result.status, result.stdout).toBe(1);
    const report = JSON.parse(result.stdout) as AccessibilityReport;
    expect(report.checks.headings.h1Count).toBe(0);
    expect(
      report.violations.some(
        (violation) =>
          violation.check === 'heading structure' &&
          violation.message.includes('has no h1 element'),
      ),
    ).toBe(true);
  });

  for (const expected of NEW_FAMILY_CASES) {
    it(`audits the ${expected.type} artifact with zero violations`, (ctx) => {
      requireBrowser(ctx);
      const result = runHarness([
        'a11y',
        artifactPath(expected.artifact),
        '--json',
      ]);
      expect(result.status, result.stdout).toBe(0);
      const report = JSON.parse(result.stdout) as AccessibilityReport;
      expect(report.artifactType).toBe(expected.type);
      expect(report.violations).toEqual([]);
      expect(report.checks.keyboardReachability.candidates).toBeGreaterThan(0);
      expect(report.checks.keyboardReachability.reached).toBe(
        report.checks.keyboardReachability.candidates,
      );
      expect(report.checks.focusVisibility.invisible).toEqual([]);
      expect(report.checks.headings.requireH1).toBe(expected.requireH1);
      expect(report.checks.headings.h1Count).toBe(expected.h1Count);
      expect(report.checks.aria.violations).toBe(0);
      expect(report.checks.contrast.violations).toBe(0);
    });
  }

  it('reports the missing h1 as an advisory for the interactive architecture-map artifact', (ctx) => {
    requireBrowser(ctx);
    const result = runHarness([
      'a11y',
      artifactPath('architecture-map.html'),
      '--json',
    ]);
    expect(result.status, result.stdout).toBe(0);
    const report = JSON.parse(result.stdout) as AccessibilityReport;
    expect(report.violations).toEqual([]);
    expect(
      report.advisories.some(
        (advisory) => advisory.check === 'heading structure',
      ),
    ).toBe(true);
  });

  it('fails when an interactive control is not reachable by keyboard traversal', (ctx) => {
    requireBrowser(ctx);
    const mutated = buildMutation('report.html', 'report-unreachable.html', [
      [
        '</body>',
        '<button type="button" tabindex="-1">detached control</button></body>',
      ],
    ]);
    const result = runHarness(['a11y', mutated, '--json']);
    expect(result.status, result.stdout).toBe(1);
    const report = JSON.parse(result.stdout) as AccessibilityReport;
    expect(
      report.checks.keyboardReachability.unreachable.length,
    ).toBeGreaterThan(0);
    expect(
      report.violations.some(
        (violation) => violation.check === 'keyboard reachability',
      ),
    ).toBe(true);
  });
});

describe('committed golden integrity', () => {
  it('records the deterministic capture context and matching hashes for every committed golden', () => {
    for (const caseName of [
      'report-fixture',
      'codebase-map-fixture',
      'design-tokens-fixture',
      'security-report-fixture',
      'research-report-fixture',
      'investigation-report-fixture',
      'lesson-fixture',
      'architecture-map-fixture',
      'accessibility-review-fixture',
      'feature-design-fixture',
      'pr-walkthrough-fixture',
    ]) {
      const manifestPath = join(SNAPSHOTS_DIR, `${caseName}.json`);
      expect(existsSync(manifestPath), manifestPath).toBe(true);
      const manifest = JSON.parse(
        readFileSync(manifestPath, 'utf-8'),
      ) as GoldenManifest;
      expect(manifest.case).toBe(caseName);
      expect(manifest.viewport).toEqual({
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
      });
      expect(manifest.fullPage).toBe(false);
      expect(manifest.png.width).toBe(1440);
      expect(manifest.png.height).toBe(900);
      const goldenPath = join(SNAPSHOTS_DIR, `${caseName}.png`);
      expect(existsSync(goldenPath), goldenPath).toBe(true);
      const golden = readFileSync(goldenPath);
      expect(manifest.png.bytes).toBe(golden.length);
      expect(manifest.png.sha256).toBe(
        createHash('sha256').update(golden).digest('hex'),
      );
    }
  });
});
