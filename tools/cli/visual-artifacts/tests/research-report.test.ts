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
import { researchReportArtifactType } from '../src/domain/types/research-report';
import { researchReportHtmlRenderer } from '../src/renderers/research-report-html';
import { inlineSourceAdapter } from '../src/sources/inline';
import { htmlOutputValidator } from '../src/validators/html';

registerSourceAdapter(inlineSourceAdapter);
registerArtifactType(researchReportArtifactType);
registerRenderer(researchReportHtmlRenderer);
registerValidator(htmlOutputValidator);

const FIXTURE = fileURLToPath(
  new URL('.fixtures/research-report.source.fixture', import.meta.url),
);
const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
const CREATED_AT = '2026-12-10T10:00:00.000Z';
let outDir: string;

beforeAll(() => {
  outDir = mkdtempSync(join(tmpdir(), 'visual-artifacts-research-'));
});

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

function context(): { workspaceRoot: string; log: () => void } {
  return { workspaceRoot: WORKSPACE_ROOT, log: () => undefined };
}

interface FixtureClaim {
  id: string;
  links?: { rel: string; target: string }[];
  evidence: {
    kind: string;
    ref: string;
    path?: string;
    line?: number;
    sourceId?: string;
  }[];
}

function fixtureSource(): {
  payload: {
    researchQuestions: { answeredBy?: string[] }[];
    sources: { id: string; classification: string }[];
    claims: FixtureClaim[];
  };
} {
  return JSON.parse(readFileSync(FIXTURE, 'utf8')) as ReturnType<
    typeof fixtureSource
  >;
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

function firstClaim(source: ReturnType<typeof fixtureSource>): FixtureClaim {
  const claim = source.payload.claims[0];
  if (claim === undefined) {
    throw new Error('fixture must contain at least one claim');
  }
  return claim;
}

function firstSource(source: ReturnType<typeof fixtureSource>) {
  const record = source.payload.sources[0];
  if (record === undefined) {
    throw new Error('fixture must contain at least one source');
  }
  return record;
}

function firstQuestion(source: ReturnType<typeof fixtureSource>) {
  const question = source.payload.researchQuestions[0];
  if (question === undefined) {
    throw new Error('fixture must contain at least one question');
  }
  return question;
}

function secondClaimEvidence(source: ReturnType<typeof fixtureSource>) {
  const evidence = source.payload.claims[1]?.evidence[0];
  if (evidence === undefined) {
    throw new Error('fixture claim must carry evidence');
  }
  return evidence;
}

describe('research report artifact build', () => {
  it('builds and validates a standalone research report with a bound sidecar', async () => {
    const outputPath = join(outDir, 'research-report.html');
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
      '<title>Citation verification for research artifacts</title>',
    );
    expect(html).toContain('id="va-metadata"');
    expect(html).toContain('id="va-payload"');
    expect(html).toContain('"artifact_type":"research-report"');
    const sidecar = JSON.parse(readFileSync(summary.sidecarPath, 'utf8')) as {
      artifact_type: string;
      output_sha256: string;
      formats: {
        format_id: string;
        validated: boolean;
        findings_summary: { errors: number; warnings: number };
      }[];
    };
    expect(sidecar.artifact_type).toBe('research-report');
    expect(sidecar.output_sha256).toBe(sha256Hex(Buffer.from(html)));
    expect(sidecar.formats[0]?.format_id).toBe('html');
    expect(sidecar.formats[0]?.validated).toBe(true);
    expect(sidecar.formats[0]?.findings_summary).toEqual({
      errors: 0,
      warnings: 0,
    });
  });

  it('rejects claim links that point at unknown claims and writes nothing', async () => {
    const source = fixtureSource();
    firstClaim(source).links = [{ rel: 'supports', target: 'ghost-claim' }];
    const summary = await buildFixture(source, 'dangling-link');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      'VA-RESEARCH-CLAIM-LINK-UNKNOWN',
    ]);
    expect(existsSync(join(outDir, 'dangling-link.html'))).toBe(false);
  });

  it('rejects sources classified against their kind', async () => {
    const source = fixtureSource();
    firstSource(source).classification = 'derived';
    const summary = await buildFixture(source, 'class-mismatch');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      'VA-RESEARCH-SOURCE-CLASS-MISMATCH',
    ]);
  });

  it('rejects answered questions that cite no claim', async () => {
    const source = fixtureSource();
    const answered = firstQuestion(source);
    delete answered.answeredBy;
    const summary = await buildFixture(source, 'unanswered');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      'VA-RESEARCH-QUESTION-UNANSWERED',
    ]);
  });

  it('rejects claim evidence that does not resolve on disk', async () => {
    const source = fixtureSource();
    const evidence = secondClaimEvidence(source);
    evidence.path = 'src/absent.ts';
    evidence.ref = 'src/absent.ts';
    const summary = await buildFixture(source, 'missing-file');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      'VA-REPORT-EVIDENCE-FILE-MISSING',
    ]);
    expect(summary.findings[0]?.path).toBe(
      'claims/offline-first-decision/evidence/0',
    );
  });
});
