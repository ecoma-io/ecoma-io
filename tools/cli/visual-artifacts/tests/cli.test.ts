import { execFileSync } from 'node:child_process';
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
import { run } from '@workspace/process';
import { GENERATOR_VERSION } from '../src/domain/versions';
import { hyperframesSpawnArgv } from '../src/video-hyperframes';
import { bundledCliPath } from './helpers/cli-bundle';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
const CLI_ENTRY = join(WORKSPACE_ROOT, 'tools/cli/visual-artifacts/index.ts');
const SOURCE_FIXTURE = join(
  import.meta.dirname,
  './.fixtures/codebase-map.source.fixture',
);
const REPORT_SOURCE_FIXTURE = join(
  import.meta.dirname,
  './.fixtures/report.source.fixture',
);
const BROWSER_ENSURE_TIMEOUT_MS = 300_000;

interface RunResult {
  status: number;
  stdout: string;
  stderr: string;
}

let workspace: string;

function runCli(args: string[]): RunResult {
  return runCliEnv(args, {});
}

function runCliEnv(args: string[], env: Record<string, string>): RunResult {
  try {
    const stdout = execFileSync(
      process.execPath,
      [bundledCliPath(CLI_ENTRY), ...args],
      {
        cwd: WORKSPACE_ROOT,
        encoding: 'utf-8',
        env: { ...process.env, ...env },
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function recordAt(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Error(`${label} is not an object`);
  }
  return value;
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

beforeAll(async () => {
  workspace = mkdtempSync(join(tmpdir(), 'visual-artifacts-cli-'));
  writeFileSync(
    sourcePath('source.json'),
    readFileSync(SOURCE_FIXTURE, 'utf-8'),
  );
  writeFileSync(
    sourcePath('report.json'),
    readFileSync(REPORT_SOURCE_FIXTURE, 'utf-8'),
  );
  const result = await run(hyperframesSpawnArgv(['browser', 'ensure']), {
    timeoutMs: BROWSER_ENSURE_TIMEOUT_MS,
  });
  if (
    result.timedOut ||
    result.spawnError !== undefined ||
    result.status !== 0
  ) {
    const detail =
      result.spawnError?.message ??
      (result.timedOut ? 'timed out' : `exit code ${result.status}`);
    throw new Error(
      `could not provision the hyperframes render browser ('hyperframes browser ensure' ${detail}); run 'pnpm exec hyperframes browser ensure' once manually and check HYPERFRAMES_CACHE_DIR permissions (the cache directory must not be group-writable)`,
    );
  }
}, BROWSER_ENSURE_TIMEOUT_MS);

afterAll(() => {
  rmSync(workspace, { recursive: true, force: true });
});

describe('visual-artifacts CLI end to end', () => {
  it('builds an artifact and sidecar from an inline source wrapper', () => {
    const result = build('source.json', 'map.html');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`wrote ${outputPath('map.html')}`);
    expect(existsSync(outputPath('map.html'))).toBe(true);
    expect(existsSync(outputPath('map.html.va.json'))).toBe(true);
    const sidecar = JSON.parse(
      readFileSync(outputPath('map.html.va.json'), 'utf-8'),
    ) as {
      artifact_type: string;
      output: string;
      created_at: string;
      source_fingerprints: { inline: string };
      sources: { source_type: string; ref: Record<string, unknown> }[];
      formats: {
        format_id: string;
        validated: boolean;
        findings_summary: { errors: number; warnings: number };
      }[];
    };
    expect(sidecar.artifact_type).toBe('codebase-map');
    expect(sidecar.output).toBe('map.html');
    expect(sidecar.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/u);
    expect(sidecar.source_fingerprints.inline).toMatch(/^sha256:/u);
    expect(sidecar.sources).toEqual([
      {
        source_type: 'inline',
        ref: { kind: 'inline', path: sourcePath('source.json') },
      },
    ]);
    expect(sidecar.formats).toEqual([
      {
        format_id: 'html',
        validated: true,
        findings_summary: { errors: 0, warnings: 0 },
      },
    ]);
  });

  it('builds, validates and inspects a report artifact through the citty commands', () => {
    const built = build('report.json', 'report.html');
    expect(built.status).toBe(0);
    expect(built.stdout).toContain(`wrote ${outputPath('report.html')}`);
    const validated = runCli(['validate', outputPath('report.html'), '--json']);
    expect(validated.status).toBe(0);
    const validatedSummary = JSON.parse(validated.stdout) as {
      valid: boolean;
      findings: unknown[];
    };
    expect(validatedSummary.valid).toBe(true);
    expect(validatedSummary.findings).toEqual([]);
    const inspected = runCli(['inspect', outputPath('report.html'), '--json']);
    expect(inspected.status).toBe(0);
    const metadata = recordAt(
      recordAt(JSON.parse(inspected.stdout), 'inspect output').metadata,
      'metadata',
    );
    expect(metadata.artifact_type).toBe('report');
    expect(metadata.payload_schema_version).toBe(1);
  });

  it('builds, validates and inspects a design-tokens artifact from the ui-foundation source', () => {
    const built = runCli([
      'build',
      '--source-type',
      'ui-foundation',
      '--out',
      outputPath('tokens.html'),
      '--json',
    ]);
    expect(built.status).toBe(0);
    const summary = JSON.parse(built.stdout) as {
      written: boolean;
      findings: unknown[];
    };
    expect(summary.written).toBe(true);
    expect(summary.findings).toEqual([]);
    const sidecar = JSON.parse(
      readFileSync(outputPath('tokens.html.va.json'), 'utf-8'),
    ) as {
      artifact_type: string;
      source_fingerprints: Record<string, string>;
      sources: { source_type: string; ref: Record<string, unknown> }[];
    };
    expect(sidecar.artifact_type).toBe('design-tokens');
    expect(sidecar.sources).toEqual([
      { source_type: 'ui-foundation', ref: { kind: 'ui-foundation' } },
    ]);
    expect(sidecar.source_fingerprints['ui-foundation']).toMatch(/^sha256:/u);
    const validated = runCli(['validate', outputPath('tokens.html'), '--json']);
    expect(validated.status).toBe(0);
    const validatedSummary = JSON.parse(validated.stdout) as { valid: boolean };
    expect(validatedSummary.valid).toBe(true);
    const inspected = runCli(['inspect', outputPath('tokens.html'), '--json']);
    expect(inspected.status).toBe(0);
    const metadata = recordAt(
      recordAt(JSON.parse(inspected.stdout), 'inspect output').metadata,
      'metadata',
    );
    expect(metadata.artifact_type).toBe('design-tokens');
    expect(metadata.payload_schema_version).toBe(1);
  });

  it('prints a single JSON summary in --json build mode', () => {
    const result = build('source.json', 'json.html', ['--json']);
    expect(result.status).toBe(0);
    const summary = JSON.parse(result.stdout) as {
      written: boolean;
      outputPath: string;
      sidecarPath: string;
      findings: unknown[];
    };
    expect(summary.written).toBe(true);
    expect(summary.outputPath).toBe(outputPath('json.html'));
    expect(summary.sidecarPath).toBe(outputPath('json.html.va.json'));
    expect(summary.findings).toEqual([]);
  });

  it('stores slug builds under the configured artifacts root with drift across rebuilds', () => {
    const artifactsRoot = join(workspace, 'artifacts-root');
    const first = runCliEnv(
      [
        'build',
        sourcePath('source.json'),
        '--slug',
        'integration-map',
        '--json',
      ],
      { VA_ARTIFACTS_DIR: artifactsRoot },
    );
    expect(first.status).toBe(0);
    const summary = JSON.parse(first.stdout) as {
      written: boolean;
      outputPath: string;
      sidecarPath: string;
      driftedSources: string[];
    };
    expect(summary).toMatchObject({ written: true, driftedSources: [] });
    const relative = summary.outputPath.slice(artifactsRoot.length + 1);
    expect(relative).toMatch(
      /^\d{8}T\d{6}Z-integration-map\/integration-map\.html$/u,
    );
    expect(existsSync(summary.outputPath)).toBe(true);
    expect(existsSync(summary.sidecarPath)).toBe(true);
    const modified = JSON.parse(
      readFileSync(sourcePath('source.json'), 'utf-8'),
    ) as { payload: { title?: string } };
    modified.payload.title = `${modified.payload.title ?? ''} Drift`;
    writeFileSync(sourcePath('drift-slug.json'), JSON.stringify(modified));
    const second = runCliEnv(
      ['build', sourcePath('drift-slug.json'), '--out', summary.outputPath],
      { VA_ARTIFACTS_DIR: artifactsRoot },
    );
    expect(second.status).toBe(0);
    expect(second.stdout).toContain('drift: inline');
  });

  it('allocates distinct directories to concurrent same-slug builds', async () => {
    const artifactsRoot = join(workspace, 'artifacts-concurrent');
    const argv = [
      'build',
      sourcePath('source.json'),
      '--slug',
      'concurrent-map',
      '--json',
    ];
    const spawnCli = (): Promise<{
      status: number | null;
      stdout: string;
      stderr: string;
    }> =>
      run([process.execPath, bundledCliPath(CLI_ENTRY), ...argv], {
        cwd: WORKSPACE_ROOT,
        env: { ...process.env, VA_ARTIFACTS_DIR: artifactsRoot },
        timeoutMs: 120_000,
      });
    const results = await Promise.all([spawnCli(), spawnCli()]);
    const outputs = results.map((result, index) => {
      expect(result.status, `concurrent build ${index} exit`).toBe(0);
      const summary = JSON.parse(result.stdout) as {
        written: boolean;
        outputPath: string;
      };
      expect(summary.written, `concurrent build ${index} written`).toBe(true);
      const relative = summary.outputPath.slice(artifactsRoot.length + 1);
      expect(relative).toMatch(
        /^\d{8}T\d{6}(\.\d{3})?Z-concurrent-map\/concurrent-map\.html$/u,
      );
      expect(existsSync(summary.outputPath)).toBe(true);
      expect(existsSync(`${summary.outputPath}.va.json`)).toBe(true);
      return summary.outputPath;
    });
    const [firstOutput, secondOutput] = outputs as [string, string];
    expect(firstOutput).not.toBe(secondOutput);
    expect(readFileSync(firstOutput)).toEqual(readFileSync(secondOutput));
  });

  it('inspects a built output as pretty JSON metadata plus sidecar summary', () => {
    build('source.json', 'inspect.html');
    const result = runCli(['inspect', outputPath('inspect.html')]);
    expect(result.status).toBe(0);
    const report = JSON.parse(result.stdout) as {
      outputPath: string;
      metadata: Record<string, unknown>;
      sidecar: { state: string; metadata: Record<string, unknown> | null };
    };
    expect(report.outputPath).toBe(outputPath('inspect.html'));
    expect(report.metadata).toMatchObject({
      schema_version: 1,
      artifact_type: 'codebase-map',
      generator: 'visual-artifacts',
      generator_version: GENERATOR_VERSION,
      payload_schema_version: 2,
    });
    expect(report.sidecar.state).toBe('valid');
    expect(report.sidecar.metadata).not.toBeNull();
  });

  it('builds the live workspace graph via --source-type nx-graph and validates it', () => {
    const out = outputPath('nx-graph.html');
    const built = runCli(['build', '--source-type', 'nx-graph', '--out', out]);
    expect(built.status).toBe(0);
    expect(built.stdout).toContain(`wrote ${out}`);
    const validated = runCli(['validate', out]);
    expect(validated.status).toBe(0);
    const html = readFileSync(out, 'utf-8');
    const marker = 'id="va-payload">';
    const start = html.indexOf(marker) + marker.length;
    const end = html.indexOf('</script>', start);
    const payload = JSON.parse(html.slice(start, end)) as {
      nodes: { id: string }[];
    };
    expect(payload.nodes.length).toBeGreaterThan(0);
  });

  it('builds a video project into an mp4, inspects it and validates it', () => {
    const out = outputPath('clip.mp4');
    const built = runCli([
      'build',
      '--source-type',
      'video-project',
      'tools/cli/visual-artifacts/tests/.fixtures/video-mini',
      '--out',
      out,
      '--format',
      'mp4',
    ]);
    expect(built.status).toBe(0);
    expect(built.stdout).toContain(`wrote ${out}`);
    const inspected = runCli(['inspect', out, '--json']);
    expect(inspected.status).toBe(0);
    const report: unknown = JSON.parse(inspected.stdout);
    const reportFields = recordAt(report, 'inspect report');
    expect(reportFields.metadata).toBeNull();
    const sidecarFields = recordAt(
      recordAt(reportFields, 'inspect report').sidecar,
      'inspect sidecar summary',
    );
    expect(sidecarFields.state).toBe('valid');
    expect(sidecarFields.metadata).toMatchObject({
      render: {
        engine: 'hyperframes',
        format_id: 'mp4',
        composition_id: 'mini',
        fps: 30,
        width: 320,
        height: 240,
        duration_s: 1,
      },
    });
    const validated = runCli(['validate', out]);
    expect(validated.status).toBe(0);
    expect(validated.stderr).toBe('');
    const tampered = readFileSync(out);
    writeFileSync(
      out,
      Buffer.concat([
        tampered.subarray(0, 4096),
        Buffer.alloc(8, 0xab),
        tampered.subarray(4104),
      ]),
    );
    const revalidated = runCli(['validate', out, '--json']);
    expect(revalidated.status).toBe(1);
    const revalidatedReport: unknown = JSON.parse(revalidated.stdout);
    const findings = recordAt(revalidatedReport, 'validate report')
      .findings as {
      code: string;
    }[];
    expect(findings.map((finding) => finding.code)).toContain(
      'VA-SIDECAR-HASH-MISMATCH',
    );
  }, 120_000);
});

describe('visual-artifacts CLI payload schema versions', () => {
  it('builds and validates an inline v2 payload with boundaries, sublabels and edge variants', () => {
    writeFileSync(
      sourcePath('v2.json'),
      JSON.stringify({
        schema_version: 1,
        artifact_type: 'codebase-map',
        payload: {
          title: 'Subsystem map',
          nodes: [
            {
              id: 'api',
              label: 'api',
              kind: 'app',
              group: 'apps',
              description: 'Front door.',
              sublabel: 'Go HTTP',
              tag: 'owns authn',
            },
            {
              id: 'store',
              label: 'store',
              kind: 'infra',
              group: 'infras',
              description: 'Postgres.',
            },
            {
              id: 'cli',
              label: 'cli',
              kind: 'tool',
              group: 'tools',
              description: 'Tools.',
            },
          ],
          edges: [
            {
              from: 'api',
              to: 'store',
              kind: 'static',
              label: 'sql over pgbouncer',
              variant: 'emphasis',
            },
            { from: 'api', to: 'cli', kind: 'implicit' },
          ],
          boundaries: [
            {
              id: 'platform-core',
              label: 'Platform core',
              wraps: ['api', 'store'],
            },
          ],
          layout: {
            algorithm: 'elk-layered',
            options: { 'elk.direction': 'RIGHT' },
          },
        },
      }),
    );
    const built = build('v2.json', 'v2.html');
    expect(built.status).toBe(0);
    expect(existsSync(outputPath('v2.html'))).toBe(true);
    expect(existsSync(outputPath('v2.html.va.json'))).toBe(true);
    const validated = runCli(['validate', outputPath('v2.html'), '--json']);
    expect(validated.status).toBe(0);
    const report = JSON.parse(validated.stdout) as {
      valid: boolean;
      findings: unknown[];
    };
    expect(report.valid).toBe(true);
    expect(report.findings).toEqual([]);
    const sidecar = JSON.parse(
      readFileSync(outputPath('v2.html.va.json'), 'utf-8'),
    ) as { payload_schema_version: number };
    expect(sidecar.payload_schema_version).toBe(2);
    const html = readFileSync(outputPath('v2.html'), 'utf-8');
    expect(html).toContain('Platform core');
    expect(html).toContain('sql over pgbouncer');
    expect(html).toContain('va-boundary');
    expect(html).toContain('va-edge-emphasis');
    expect(html).toContain('va-node-sublabel');
  });

  it('still builds and validates a v1 payload and reports drift across rebuilds', () => {
    const built = build('source.json', 'v1-compat.html');
    expect(built.status).toBe(0);
    const validated = runCli([
      'validate',
      outputPath('v1-compat.html'),
      '--json',
    ]);
    expect(validated.status).toBe(0);
    const report = JSON.parse(validated.stdout) as { valid: boolean };
    expect(report.valid).toBe(true);
    const original = JSON.parse(
      readFileSync(sourcePath('source.json'), 'utf-8'),
    ) as { payload: { title?: string } };
    original.payload.title = `${original.payload.title ?? ''} Drifted`;
    writeFileSync(sourcePath('v1-drift.json'), JSON.stringify(original));
    const rebuilt = build('v1-drift.json', 'v1-compat.html');
    expect(rebuilt.status).toBe(0);
    expect(rebuilt.stdout).toContain('drift: inline');
  });
});
