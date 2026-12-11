import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { gitEnv } from '@workspace/process';
import { createGitRepo } from '@workspace/test-utils';

import { build } from '../src/domain/build';
import {
  registerArtifactType,
  registerRenderer,
  registerSourceAdapter,
  registerValidator,
} from '../src/domain/registry';
import { prWalkthroughArtifactType } from '../src/domain/types/pr-walkthrough';
import { prWalkthroughHtmlRenderer } from '../src/renderers/pr-walkthrough-html';
import { gitPrSourceAdapter } from '../src/sources/git-pr';
import { inlineSourceAdapter } from '../src/sources/inline';
import { htmlOutputValidator } from '../src/validators/html';

registerSourceAdapter(inlineSourceAdapter);
registerSourceAdapter(gitPrSourceAdapter);
registerArtifactType(prWalkthroughArtifactType);
registerRenderer(prWalkthroughHtmlRenderer);
registerValidator(htmlOutputValidator);

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
const TSX = join(WORKSPACE_ROOT, 'node_modules/.bin/tsx');
const TSCONFIG = join(WORKSPACE_ROOT, 'tsconfig.json');
const SRC_ROOT = join(import.meta.dirname, '../src');

const ENTRY_LINES = [
  "import { runMain } from 'citty';",
  '',
  "import { ArtifactError } from '__SRC_ROOT__/domain/errors.ts';",
  'import {',
  '  registerArtifactType,',
  '  registerRenderer,',
  '  registerSourceAdapter,',
  "} from '__SRC_ROOT__/domain/registry.ts';",
  "import { prWalkthroughArtifactType } from '__SRC_ROOT__/domain/types/pr-walkthrough.ts';",
  "import app from '__SRC_ROOT__/index.ts';",
  "import { prWalkthroughHtmlRenderer } from '__SRC_ROOT__/renderers/pr-walkthrough-html.ts';",
  "import { gitPrSourceAdapter } from '__SRC_ROOT__/sources/git-pr.ts';",
  '',
  'function registerIfAbsent(register: () => void): void {',
  '  try {',
  '    register();',
  '  } catch (error) {',
  '    if (!(error instanceof ArtifactError)) {',
  '      throw error;',
  '    }',
  '  }',
  '}',
  '',
  'registerIfAbsent(() => registerArtifactType(prWalkthroughArtifactType));',
  'registerIfAbsent(() => registerSourceAdapter(gitPrSourceAdapter));',
  'registerIfAbsent(() => registerRenderer(prWalkthroughHtmlRenderer));',
  '',
  'await runMain(app);',
];

const APP_BASE = 'const name = "app";\nconst port = 3000;\nstart();\n';
const APP_HEAD = 'const name = "app";\nconst port = 4000;\nstart();\n';

const INTERPRETATION = {
  interpretation_schema_version: 1,
  title: 'Walkthrough: retune the app port',
  executive_summary: {
    text: 'The range retunes the app port; the churn is one modified line.',
  },
  walkthrough: [
    {
      step: 1,
      title: 'Read the port change',
      text: 'One modified line carries the whole change.',
      paths: ['src/app.ts'],
    },
  ],
};

let repo: ReturnType<typeof createGitRepo>;
let workspace: string;
let entryDir: string;
let entryPath: string;
let baseOid: string;
let headOid: string;

interface CliResult {
  status: number;
  stdout: string;
  stderr: string;
}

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

function runCli(args: string[]): CliResult {
  try {
    const stdout = execFileSync(
      TSX,
      ['--tsconfig', TSCONFIG, entryPath, ...args],
      {
        cwd: repo.dir,
        encoding: 'utf8',
        env: { ...process.env },
      },
    );
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    const failure = error as {
      status?: number;
      stdout?: string;
      stderr?: string;
    };
    return {
      status: failure.status ?? -1,
      stdout: failure.stdout ?? '',
      stderr: failure.stderr ?? '',
    };
  }
}

function writeInterpretation(name: string): string {
  const path = join(repo.dir, name);
  writeFileSync(path, JSON.stringify(INTERPRETATION));
  return path;
}

beforeAll(() => {
  repo = createGitRepo({
    prefix: 'visual-artifacts-walk-e2e-',
    files: { 'src/app.ts': APP_BASE },
  });
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'chore: fixture base']);
  baseOid = git(['rev-parse', 'HEAD']).trim();
  writeFileSync(join(repo.dir, 'src', 'app.ts'), APP_HEAD);
  git(['add', '-A']);
  git(
    ['commit', '-q', '-m', 'feat(walkthrough): retune the app port'],
    '2026-12-01T09:00:00+00:00',
  );
  headOid = git(['rev-parse', 'HEAD']).trim();
  workspace = mkdtempSync(join(tmpdir(), 'visual-artifacts-walk-e2e-out-'));
  entryDir = mkdtempSync(join(tmpdir(), 'visual-artifacts-walk-entry-'));
  symlinkSync(
    join(WORKSPACE_ROOT, 'node_modules'),
    join(entryDir, 'node_modules'),
    'dir',
  );
  entryPath = join(entryDir, 'walkthrough-cli-entry.mts');
  writeFileSync(
    entryPath,
    ENTRY_LINES.join('\n').replaceAll('__SRC_ROOT__', SRC_ROOT),
  );
}, 60_000);

afterAll(() => {
  repo.cleanup();
  rmSync(workspace, { recursive: true, force: true });
  rmSync(entryDir, { recursive: true, force: true });
});

describe('pr-walkthrough CLI end to end', () => {
  it('builds a walkthrough from a git range and validates the published output', () => {
    const out = join(workspace, 'walkthrough.html');
    const buildResult = runCli([
      'build',
      '--source-type',
      'git-pr',
      '--base',
      baseOid,
      '--head',
      headOid,
      '--interpretation',
      writeInterpretation('roundtrip-interp.json'),
      '--out',
      out,
    ]);
    expect(buildResult.status).toBe(0);
    expect(buildResult.stdout).toContain(`wrote ${out}`);
    expect(existsSync(out)).toBe(true);
    expect(existsSync(`${out}.va.json`)).toBe(true);
    const sidecar = JSON.parse(readFileSync(`${out}.va.json`, 'utf8')) as {
      artifact_type: string;
      sources: { source_type: string }[];
      formats: { format_id: string; validated: boolean }[];
    };
    expect(sidecar.artifact_type).toBe('pr-walkthrough');
    expect(sidecar.sources).toEqual([
      expect.objectContaining({ source_type: 'git-pr' }),
    ]);
    expect(sidecar.formats).toEqual([
      expect.objectContaining({ format_id: 'html', validated: true }),
    ]);
    const validationResult = runCli(['validate', out, '--json']);
    expect(validationResult.status).toBe(0);
    const validation = JSON.parse(validationResult.stdout) as {
      valid: boolean;
      findings: unknown[];
    };
    expect(validation.valid).toBe(true);
    expect(validation.findings).toEqual([]);
  }, 120_000);

  it('rejects an inline pr-walkthrough source through the CLI source-type gate', () => {
    const wrapperPath = join(workspace, 'wrapper.json');
    writeFileSync(
      wrapperPath,
      JSON.stringify({
        schema_version: 1,
        artifact_type: 'pr-walkthrough',
        payload: prWalkthroughArtifactType.fixtures[0],
      }),
    );
    const out = join(workspace, 'inline.html');
    const result = runCli(['build', wrapperPath, '--out', out]);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('VA-SOURCE-TYPE-DISALLOWED');
    expect(result.stdout).toContain('git-pr');
    expect(result.stdout).toContain('not written');
    expect(existsSync(out)).toBe(false);
  }, 120_000);
});

describe('pr-walkthrough deterministic rebuild', () => {
  it('produces byte-identical output and sidecar across rebuilds', async () => {
    const interpretation = writeInterpretation('determinism-interp.json');
    const first = await build({
      sourceRef: {
        kind: 'git-pr',
        base: baseOid,
        head: headOid,
        interpretation,
      },
      outputPath: join(workspace, 'first.html'),
      formatId: 'html',
      createdAtIso: '2026-12-10T10:00:00.000Z',
      context: { workspaceRoot: repo.dir, log: () => undefined },
    });
    const second = await build({
      sourceRef: {
        kind: 'git-pr',
        base: baseOid,
        head: headOid,
        interpretation,
      },
      outputPath: join(workspace, 'second.html'),
      formatId: 'html',
      createdAtIso: '2026-12-10T10:00:00.000Z',
      context: { workspaceRoot: repo.dir, log: () => undefined },
    });
    expect(first.written).toBe(true);
    expect(second.written).toBe(true);
    expect(second.sourceFingerprints).toEqual(first.sourceFingerprints);
    expect(readFileSync(join(workspace, 'second.html'))).toEqual(
      readFileSync(join(workspace, 'first.html')),
    );
    const firstSidecar = JSON.parse(
      readFileSync(join(workspace, 'first.html.va.json'), 'utf8'),
    ) as Record<string, unknown>;
    const secondSidecar = JSON.parse(
      readFileSync(join(workspace, 'second.html.va.json'), 'utf8'),
    ) as Record<string, unknown>;
    delete firstSidecar.output;
    delete secondSidecar.output;
    delete firstSidecar.sidecar_seal;
    delete secondSidecar.sidecar_seal;
    expect(secondSidecar).toEqual(firstSidecar);
  });
});
