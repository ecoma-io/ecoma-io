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

import { UI_FOUNDATION_TOKENS_PATH } from '../src/sources/ui-foundation';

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
const TSX = join(WORKSPACE_ROOT, 'node_modules/.bin/tsx');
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
const HOOK_TIMEOUT_MS = 120_000;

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
  return runCommand(TSX, [CLI_ENTRY, 'build', source, '--out', out]);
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
  if (tokensAvailable) {
    const built = runCommand(TSX, [
      CLI_ENTRY,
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
});

describe('committed golden integrity', () => {
  it('records the deterministic capture context and matching hashes for every committed golden', () => {
    for (const caseName of [
      'report-fixture',
      'codebase-map-fixture',
      'design-tokens-fixture',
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
