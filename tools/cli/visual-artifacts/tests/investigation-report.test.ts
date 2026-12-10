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
import {
  registerArtifactType,
  registerRenderer,
  registerSourceAdapter,
  registerValidator,
} from '../src/domain/registry';
import { sha256Hex } from '../src/domain/sidecar';
import { investigationReportArtifactType } from '../src/domain/types/investigation-report';
import { investigationReportHtmlRenderer } from '../src/renderers/investigation-report-html';
import { inlineSourceAdapter } from '../src/sources/inline';
import { htmlOutputValidator } from '../src/validators/html';

registerSourceAdapter(inlineSourceAdapter);
registerArtifactType(investigationReportArtifactType);
registerRenderer(investigationReportHtmlRenderer);
registerValidator(htmlOutputValidator);

const FIXTURE = fileURLToPath(
  new URL('.fixtures/investigation-report.source.fixture', import.meta.url),
);
const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
const CREATED_AT = '2026-12-10T10:00:00.000Z';
let outDir: string;

beforeAll(() => {
  outDir = mkdtempSync(join(tmpdir(), 'visual-artifacts-investigation-'));
});

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

function context(): { workspaceRoot: string; log: () => void } {
  return { workspaceRoot: WORKSPACE_ROOT, log: () => undefined };
}

function fixtureSource(): {
  payload: {
    rootCause: { claimId: string };
    experiments: { outcome: string }[];
    observations: {
      id: string;
      evidence: { kind: string; ref: string; path?: string }[];
    }[];
    timeline: { at: string }[];
  };
} {
  return JSON.parse(readFileSync(FIXTURE, 'utf8')) as ReturnType<
    typeof fixtureSource
  >;
}

function firstExperiment(source: ReturnType<typeof fixtureSource>) {
  const experiment = source.payload.experiments[0];
  if (experiment === undefined) {
    throw new Error('fixture must contain at least one experiment');
  }
  return experiment;
}

function firstObservationEvidence(source: ReturnType<typeof fixtureSource>) {
  const evidence = source.payload.observations[0]?.evidence[0];
  if (evidence === undefined) {
    throw new Error('fixture observation must carry evidence');
  }
  return evidence;
}

function secondTimelineEntry(source: ReturnType<typeof fixtureSource>) {
  const entry = source.payload.timeline[1];
  if (entry === undefined) {
    throw new Error('fixture must contain at least two timeline entries');
  }
  return entry;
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

describe('investigation report artifact build', () => {
  it('builds and validates a standalone investigation report with a bound sidecar', async () => {
    const outputPath = join(outDir, 'investigation-report.html');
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
    expect(html).toContain(
      '<title>Sidecar mismatch in artifact publication</title>',
    );
    expect(html).toContain('id="va-metadata"');
    expect(html).toContain('id="va-payload"');
    expect(html).toContain('"artifact_type":"investigation-report"');
    const sidecar = JSON.parse(readFileSync(summary.sidecarPath, 'utf8')) as {
      artifact_type: string;
      output_sha256: string;
      formats: {
        format_id: string;
        validated: boolean;
        findings_summary: { errors: number; warnings: number };
      }[];
    };
    expect(sidecar.artifact_type).toBe('investigation-report');
    expect(sidecar.output_sha256).toBe(sha256Hex(Buffer.from(html)));
    expect(sidecar.formats[0]?.validated).toBe(true);
    expect(sidecar.formats[0]?.findings_summary).toEqual({
      errors: 0,
      warnings: 0,
    });
  });

  it('rejects a root cause that is not a confirmed hypothesis', async () => {
    const source = fixtureSource();
    source.payload.rootCause.claimId = 'cache-staleness';
    const summary = await buildFixture(source, 'unconfirmed-root');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      'VA-INV-ROOTCAUSE-NOT-CONFIRMED',
    ]);
    expect(existsSync(join(outDir, 'unconfirmed-root.html'))).toBe(false);
  });

  it('rejects experiment outcomes that contradict the hypothesis status', async () => {
    const source = fixtureSource();
    firstExperiment(source).outcome = 'refuted';
    const summary = await buildFixture(source, 'outcome-mismatch');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      'VA-INV-EXPERIMENT-OUTCOME-MISMATCH',
    ]);
  });

  it('rejects observation evidence that does not resolve on disk', async () => {
    const source = fixtureSource();
    const evidence = firstObservationEvidence(source);
    evidence.path = 'src/absent.ts';
    evidence.ref = 'src/absent.ts';
    const summary = await buildFixture(source, 'missing-observation');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      'VA-REPORT-EVIDENCE-FILE-MISSING',
    ]);
    expect(summary.findings[0]?.path).toBe(
      'observations/rename-order/evidence/0',
    );
  });

  it('warns without failing when a timeline entry predates its predecessor', async () => {
    const source = fixtureSource();
    secondTimelineEntry(source).at = '2026-12-10T08:00:00.000Z';
    const summary = await buildFixture(source, 'timeline-order');
    expect(summary.written).toBe(true);
    expect(summary.findings).toHaveLength(1);
    expect(summary.findings[0]).toMatchObject({
      code: 'VA-INV-TIMELINE-ORDER',
      severity: 'warning',
      path: 'timeline/1',
    });
  });
});
