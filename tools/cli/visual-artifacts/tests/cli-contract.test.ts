import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { GENERATOR_VERSION } from '../src/domain/versions';
import { bundledCliPath } from './helpers/cli-bundle';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
const CLI_ENTRY = join(WORKSPACE_ROOT, 'tools/cli/visual-artifacts/index.ts');
const SOURCE_FIXTURE = join(
  import.meta.dirname,
  './.fixtures/codebase-map.source.fixture',
);

interface RunResult {
  status: number;
  stdout: string;
  stderr: string;
}

let workspace: string;

function runCli(args: string[]): RunResult {
  try {
    const stdout = execFileSync(
      process.execPath,
      [bundledCliPath(CLI_ENTRY), ...args],
      {
        cwd: WORKSPACE_ROOT,
        encoding: 'utf-8',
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

function sourcePath(name: string): string {
  return join(workspace, name);
}

function outputPath(name: string): string {
  return join(workspace, name);
}

function build(
  source: string,
  out: string,
  extraArgs: string[] = [],
): RunResult {
  return runCli([
    'build',
    sourcePath(source),
    '--out',
    outputPath(out),
    ...extraArgs,
  ]);
}

beforeAll(() => {
  workspace = mkdtempSync(join(tmpdir(), 'visual-artifacts-cli-contract-'));
  writeFileSync(
    sourcePath('source.json'),
    readFileSync(SOURCE_FIXTURE, 'utf-8'),
  );
  const built = build('source.json', 'map.html');
  if (built.status !== 0) {
    throw new Error(`map fixture build failed: ${built.stderr}`);
  }
}, 120_000);

afterAll(() => {
  rmSync(workspace, { recursive: true, force: true });
});

describe('visual-artifacts CLI usage contract', () => {
  it('rejects a source argument for --source-type ui-foundation with exit 2', () => {
    const result = runCli([
      'build',
      'extra.json',
      '--source-type',
      'ui-foundation',
      '--out',
      outputPath('tokens-extra.html'),
    ]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('does not take a source argument');
    expect(existsSync(outputPath('tokens-extra.html'))).toBe(false);
  });

  it('rejects an invalid slug with exit 2', () => {
    const result = runCli([
      'build',
      sourcePath('source.json'),
      '--slug',
      'Integration_Map',
    ]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('invalid --slug: Integration_Map');
  });

  it('validates a freshly built output with exit 0 and no findings', () => {
    const result = runCli(['validate', outputPath('map.html')]);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
  });

  it('reports a tampered CSP as an error finding with exit 1 in --json mode', () => {
    copyFileSync(outputPath('map.html'), outputPath('tampered.html'));
    copyFileSync(
      outputPath('map.html.va.json'),
      outputPath('tampered.html.va.json'),
    );
    const original = readFileSync(outputPath('tampered.html'), 'utf-8');
    writeFileSync(
      outputPath('tampered.html'),
      original.replaceAll('&#39;none&#39;', '&#39;self&#39;'),
    );
    const result = runCli(['validate', outputPath('tampered.html'), '--json']);
    expect(result.status).toBe(1);
    const report = JSON.parse(result.stdout) as {
      valid: boolean;
      findings: { code: string; severity: string }[];
    };
    expect(report.valid).toBe(false);
    expect(report.findings.map((finding) => finding.code)).toEqual([
      'VA-HTML-CSP-MISMATCH',
      'VA-SIDECAR-HASH-MISMATCH',
    ]);
    expect(report.findings[0]?.severity).toBe('error');
  });

  it('reports a missing sidecar as VA-SIDECAR-MISSING with exit 1', () => {
    unlinkSync(outputPath('map.html.va.json'));
    const result = runCli(['validate', outputPath('map.html'), '--json']);
    expect(result.status).toBe(1);
    const report = JSON.parse(result.stdout) as {
      findings: { code: string; path: string }[];
    };
    expect(report.findings.map((finding) => finding.code)).toEqual([
      'VA-SIDECAR-MISSING',
    ]);
    expect(report.findings[0]?.path).toBe(outputPath('map.html.va.json'));
  });

  it('exits 2 for a missing source file without writing anything', () => {
    const result = build('absent.json', 'never.html');
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('cannot read source file');
    expect(existsSync(outputPath('never.html'))).toBe(false);
    expect(existsSync(outputPath('never.html.va.json'))).toBe(false);
  });

  it('exits 2 for a payload that violates the schema and writes nothing', () => {
    writeFileSync(
      sourcePath('broken.json'),
      JSON.stringify({
        schema_version: 1,
        artifact_type: 'codebase-map',
        payload: {
          title: 'Broken',
          nodes: [
            {
              id: 'x',
              label: 'x',
              kind: 'bogus',
              group: '',
              description: '',
            },
          ],
          edges: [],
          layout: { algorithm: 'elk-layered', options: {} },
        },
      }),
    );
    const result = build('broken.json', 'broken.html');
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('does not match its schema');
    expect(existsSync(outputPath('broken.html'))).toBe(false);
    expect(existsSync(outputPath('broken.html.va.json'))).toBe(false);
  });

  it('rejects an --out path ending in .va.json with exit 2', () => {
    const result = build('source.json', 'reserved.va.json');
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('.va.json');
    expect(existsSync(outputPath('reserved.va.json'))).toBe(false);
  });

  it('exits 2 for a validate output with an unsupported extension', () => {
    const bogus = outputPath('artifact.txt');
    writeFileSync(bogus, 'not an artifact');
    const result = runCli(['validate', bogus]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('unsupported format');
    expect(result.stderr).toContain('supported formats: html, mp4');
  });

  it('prints usage for --help on a subcommand', () => {
    const result = runCli(['build', '--help']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('build');
    expect(result.stdout).toContain('--out');
  });

  it('exits 2 for an unknown command with a usage message on stderr', () => {
    const result = runCli(['nope']);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Unknown command: nope');
    expect(result.stderr).toContain(
      'build, inspect, list, narrate, transcribe, validate',
    );
  });

  it('prints usage to stderr and exits 2 when invoked with no arguments', () => {
    const result = runCli([]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('visual-artifacts');
    expect(result.stderr).toContain('build');
    expect(result.stdout).toBe('');
  });

  it('prints the generator version for a subcommand --version flag', () => {
    const result = runCli(['build', '--version']);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`${GENERATOR_VERSION}\n`);
  });

  it('prints the citty version banner for the root --version flag', () => {
    const result = runCli(['--version']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(GENERATOR_VERSION);
  });

  it('lists the registered types, formats and renderer pairs', () => {
    const result = runCli(['list', '--json']);
    expect(result.status).toBe(0);
    const report = JSON.parse(result.stdout) as {
      types: { typeId: string; payloadSchemaVersion: number }[];
      formats: string[];
      rendererPairs: { typeId: string; formatId: string }[];
    };
    expect(report.types).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          typeId: 'codebase-map',
          payloadSchemaVersion: 2,
        }),
        expect.objectContaining({
          typeId: 'design-tokens',
          payloadSchemaVersion: 1,
        }),
        expect.objectContaining({
          typeId: 'report',
          payloadSchemaVersion: 1,
        }),
        expect.objectContaining({
          typeId: 'video',
          payloadSchemaVersion: 2,
        }),
      ]),
    );
    expect(report.types).toHaveLength(26);
    expect(report.formats).toEqual(['html', 'mp4']);
    expect(report.rendererPairs).toEqual(
      expect.arrayContaining([
        { typeId: 'codebase-map', formatId: 'html' },
        { typeId: 'design-tokens', formatId: 'html' },
        { typeId: 'report', formatId: 'html' },
        { typeId: 'video', formatId: 'mp4' },
      ]),
    );
    expect(report.rendererPairs).toHaveLength(26);
  });
});
