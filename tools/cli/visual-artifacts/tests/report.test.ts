import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { build } from '../src/domain/build';
import { ArtifactError } from '../src/domain/errors';
import {
  registerArtifactType,
  registerRenderer,
  registerSourceAdapter,
  registerValidator,
} from '../src/domain/registry';
import { sha256Hex } from '../src/domain/sidecar';
import { reportArtifactType } from '../src/domain/types/report';
import { reportHtmlRenderer } from '../src/renderers/report-html';
import { inlineSourceAdapter } from '../src/sources/inline';
import { htmlOutputValidator } from '../src/validators/html';

registerSourceAdapter(inlineSourceAdapter);
registerArtifactType(reportArtifactType);
registerRenderer(reportHtmlRenderer);
registerValidator(htmlOutputValidator);

const FIXTURE = fileURLToPath(
  new URL('.fixtures/report.source.fixture', import.meta.url),
);
const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
const CREATED_AT = '2026-12-10T10:00:00.000Z';
let outDir: string;

beforeAll(() => {
  outDir = mkdtempSync(join(tmpdir(), 'visual-artifacts-report-'));
});

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

function context(): { workspaceRoot: string; log: () => void } {
  return { workspaceRoot: WORKSPACE_ROOT, log: () => undefined };
}

async function buildFixture(
  source: unknown,
  name: string,
): Promise<Awaited<ReturnType<typeof build>>> {
  const sourcePath = join(outDir, `${name}.json`);
  writeFileSync(sourcePath, JSON.stringify(source));
  return build({
    sourceRef: { kind: 'inline', path: sourcePath },
    outputPath: join(outDir, `${name}.html`),
    formatId: 'html',
    createdAtIso: CREATED_AT,
    context: context(),
  });
}

function fixtureSource(): {
  payload: {
    title: string;
    summary: string;
    findings: {
      id: string;
      evidence: {
        kind: string;
        ref: string;
        path?: string;
        line?: number;
        symbol?: string;
      }[];
    }[];
  };
} {
  return JSON.parse(readFileSync(FIXTURE, 'utf8')) as ReturnType<
    typeof fixtureSource
  >;
}

function firstFinding(source: ReturnType<typeof fixtureSource>) {
  const finding = source.payload.findings[0];
  if (!finding) throw new Error('fixture must contain at least one finding');
  return finding;
}

describe('report artifact build', () => {
  it('builds and validates a standalone report artifact with a bound sidecar', async () => {
    const outputPath = join(outDir, 'report.html');
    const summary = await build({
      sourceRef: { kind: 'inline', path: FIXTURE },
      outputPath,
      formatId: 'html',
      createdAtIso: CREATED_AT,
      context: context(),
    });
    expect(summary.written).toBe(true);
    expect(summary.findings).toEqual([]);
    const html = readFileSync(outputPath, 'utf8');
    expect(html).toContain('<title>Dependency hardening review</title>');
    expect(html).toContain('id="va-metadata"');
    expect(html).toContain('id="va-payload"');
    const sidecar = JSON.parse(readFileSync(summary.sidecarPath, 'utf8')) as {
      artifact_type: string;
      output_sha256: string;
      formats: {
        format_id: string;
        validated: boolean;
        findings_summary: { errors: number; warnings: number };
      }[];
    };
    expect(sidecar.artifact_type).toBe('report');
    expect(sidecar.output_sha256).toBe(sha256Hex(Buffer.from(html)));
    expect(sidecar.formats[0]?.format_id).toBe('html');
    expect(sidecar.formats[0]?.validated).toBe(true);
    expect(sidecar.formats[0]?.findings_summary).toEqual({
      errors: 0,
      warnings: 0,
    });
  });

  it('rejects a report with duplicate finding ids and writes nothing', async () => {
    const source = fixtureSource();
    const first = firstFinding(source);
    source.payload.findings = [first, first];
    const outputPath = join(outDir, 'duplicate.html');
    await expect(buildFixture(source, 'duplicate')).rejects.toThrow(
      ArtifactError,
    );
    expect(existsSync(outputPath)).toBe(false);
    expect(existsSync(`${outputPath}.va.json`)).toBe(false);
  });
});

describe('report evidence resolution', () => {
  it('fails the build when file evidence does not exist', async () => {
    const source = fixtureSource();
    const finding = firstFinding(source);
    finding.evidence = [
      { kind: 'file', ref: 'src/absent.ts', path: 'src/absent.ts', line: 1 },
    ];
    const summary = await buildFixture(source, 'missing-file');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((entry) => entry.code)).toEqual([
      'VA-REPORT-EVIDENCE-FILE-MISSING',
    ]);
    expect(existsSync(join(outDir, 'missing-file.html'))).toBe(false);
  });

  it('fails the build when the cited line is past the end of the file', async () => {
    const source = fixtureSource();
    const finding = firstFinding(source);
    finding.evidence = [
      {
        kind: 'file',
        ref: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
        path: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
        line: 100000,
      },
    ];
    const summary = await buildFixture(source, 'line-range');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((entry) => entry.code)).toEqual([
      'VA-REPORT-EVIDENCE-LINE-OUT-OF-RANGE',
    ]);
  });

  it('fails the build when a commit is not present in the repository', async () => {
    const source = fixtureSource();
    const finding = firstFinding(source);
    finding.evidence = [{ kind: 'commit', ref: 'deadbeefdeadbeef' }];
    const summary = await buildFixture(source, 'unknown-commit');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((entry) => entry.code)).toEqual([
      'VA-REPORT-EVIDENCE-COMMIT-UNKNOWN',
    ]);
  });

  it('fails the build when an evidence path escapes the workspace', async () => {
    const source = fixtureSource();
    const finding = firstFinding(source);
    finding.evidence = [
      { kind: 'file', ref: '../outside.ts', path: '../outside.ts' },
    ];
    const summary = await buildFixture(source, 'escape');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((entry) => entry.code)).toEqual([
      'VA-REPORT-EVIDENCE-PATH-UNSAFE',
    ]);
  });

  it('passes the build when the cited symbol is declared in the file', async () => {
    const source = fixtureSource();
    const finding = firstFinding(source);
    finding.evidence = [
      {
        kind: 'file',
        ref: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
        path: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
        symbol: 'buildSidecar',
      },
    ];
    const summary = await buildFixture(source, 'symbol-declared');
    expect(summary.written).toBe(true);
    expect(summary.findings).toEqual([]);
  });

  it('fails the build when the cited symbol is not declared in the file', async () => {
    const source = fixtureSource();
    const finding = firstFinding(source);
    finding.evidence = [
      {
        kind: 'file',
        ref: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
        path: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
        symbol: 'NoSuchSymbol',
      },
    ];
    const summary = await buildFixture(source, 'symbol-unknown');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((entry) => entry.code)).toEqual([
      'VA-REPORT-EVIDENCE-SYMBOL-UNKNOWN',
    ]);
    expect(existsSync(join(outDir, 'symbol-unknown.html'))).toBe(false);
  });
});
