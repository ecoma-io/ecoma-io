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

import { build } from '../src/domain/build';
import { ArtifactError } from '../src/domain/errors';
import {
  registerArtifactType,
  registerRenderer,
  registerSourceAdapter,
  registerValidator,
} from '../src/domain/registry';
import { auditReportArtifactType } from '../src/domain/types/audit-report';
import { architectureAssessmentArtifactType } from '../src/domain/types/architecture-assessment';
import { codeQualityReportArtifactType } from '../src/domain/types/code-quality-report';
import { dependencyAuditArtifactType } from '../src/domain/types/dependency-audit';
import { securityReportArtifactType } from '../src/domain/types/security-report';
import { architectureAssessmentHtmlRenderer } from '../src/renderers/engineering-report/architecture-view';
import { auditReportHtmlRenderer } from '../src/renderers/engineering-report/audit-view';
import { codeQualityReportHtmlRenderer } from '../src/renderers/engineering-report/quality-view';
import { dependencyAuditHtmlRenderer } from '../src/renderers/engineering-report/dependency-view';
import { securityReportHtmlRenderer } from '../src/renderers/engineering-report/security-view';
import { inlineSourceAdapter } from '../src/sources/inline';
import { htmlOutputValidator } from '../src/validators/html';

registerSourceAdapter(inlineSourceAdapter);
registerArtifactType(securityReportArtifactType);
registerArtifactType(auditReportArtifactType);
registerArtifactType(architectureAssessmentArtifactType);
registerArtifactType(dependencyAuditArtifactType);
registerArtifactType(codeQualityReportArtifactType);
registerRenderer(securityReportHtmlRenderer);
registerRenderer(auditReportHtmlRenderer);
registerRenderer(architectureAssessmentHtmlRenderer);
registerRenderer(dependencyAuditHtmlRenderer);
registerRenderer(codeQualityReportHtmlRenderer);
registerValidator(htmlOutputValidator);

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
const CREATED_AT = '2026-12-10T10:00:00.000Z';

function at<T>(list: readonly T[], index: number): T {
  const value = list[index];
  if (value === undefined) {
    throw new Error(`fixture list has no item at index ${index}`);
  }
  return value;
}

const ENTRIES = [
  securityReportArtifactType,
  auditReportArtifactType,
  architectureAssessmentArtifactType,
  dependencyAuditArtifactType,
  codeQualityReportArtifactType,
];

let outDir: string;

beforeAll(() => {
  outDir = mkdtempSync(join(tmpdir(), 'visual-artifacts-eng-reports-'));
});

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

function context(): { workspaceRoot: string; log: () => void } {
  return { workspaceRoot: WORKSPACE_ROOT, log: () => undefined };
}

async function buildFixture(
  typeId: string,
  payload: unknown,
  name: string,
): Promise<Awaited<ReturnType<typeof build>>> {
  const sourcePath = join(outDir, `${name}.source.json`);
  writeFileSync(
    sourcePath,
    JSON.stringify({ schema_version: 1, artifact_type: typeId, payload }),
  );
  return build({
    sourceRef: { kind: 'inline', path: sourcePath },
    outputPath: join(outDir, `${name}.html`),
    formatId: 'html',
    createdAtIso: CREATED_AT,
    context: context(),
  });
}

describe('engineering report artifact builds', () => {
  for (const entry of ENTRIES) {
    it(`builds and validates a standalone ${entry.typeId} artifact from its fixture`, async () => {
      const summary = await buildFixture(
        entry.typeId,
        entry.fixtures[0],
        entry.typeId,
      );
      expect(summary.written).toBe(true);
      expect(summary.findings).toEqual([]);
      const html = readFileSync(summary.outputPath, 'utf8');
      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('<div class="va-tabs" role="tablist"');
      const sidecar = JSON.parse(readFileSync(summary.sidecarPath, 'utf8')) as {
        artifact_type: string;
        payload_schema_version: number;
        formats: { format_id: string; validated: boolean }[];
      };
      expect(sidecar.artifact_type).toBe(entry.typeId);
      expect(sidecar.payload_schema_version).toBe(1);
      expect(sidecar.formats[0]).toEqual({
        format_id: 'html',
        validated: true,
        findings_summary: { errors: 0, warnings: 0 },
      });
    });

    it(`renders byte-identical output on repeated ${entry.typeId} builds`, async () => {
      const first = await buildFixture(
        entry.typeId,
        entry.fixtures[0],
        `${entry.typeId}-repeat-a`,
      );
      const second = await buildFixture(
        entry.typeId,
        entry.fixtures[0],
        `${entry.typeId}-repeat-b`,
      );
      expect(
        Buffer.from(readFileSync(first.outputPath)).equals(
          Buffer.from(readFileSync(second.outputPath)),
        ),
      ).toBe(true);
    });
  }

  it('aborts a build with duplicate finding ids and writes nothing', async () => {
    const entry = securityReportArtifactType;
    const payload = JSON.parse(JSON.stringify(entry.fixtures[0])) as {
      findings: unknown[];
    };
    payload.findings.push(payload.findings[0]);
    const outputPath = join(outDir, 'duplicate.html');
    const summary = await buildFixture(entry.typeId, payload, 'duplicate');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      'VA-ENG-FINDING-ID-DUPLICATE',
    ]);
    expect(existsSync(outputPath)).toBe(false);
    expect(existsSync(`${outputPath}.va.json`)).toBe(false);
  });

  it('aborts a build whose subject commit is absent from the repository', async () => {
    const entry = dependencyAuditArtifactType;
    const payload = JSON.parse(JSON.stringify(entry.fixtures[0])) as {
      subject: { commit: string };
    };
    payload.subject.commit = '0000000';
    const summary = await buildFixture(entry.typeId, payload, 'unknown-commit');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      'VA-ENG-COMMIT-UNKNOWN',
    ]);
  });

  it('surfaces file evidence that left the workspace as an error finding', async () => {
    const entry = codeQualityReportArtifactType;
    const payload = JSON.parse(JSON.stringify(entry.fixtures[0])) as {
      findings: {
        evidence: { kind: string; ref: string; path?: string; line?: number }[];
      }[];
    };
    const evidence = at(at(payload.findings, 0).evidence, 0);
    evidence.ref = '../outside.ts';
    evidence.path = '../outside.ts';
    const summary = await buildFixture(entry.typeId, payload, 'unsafe-path');
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      'VA-REPORT-EVIDENCE-PATH-UNSAFE',
    ]);
    expect(summary.findings[0]?.path).toBe(
      'findings/duplication-unmeasured/evidence/0',
    );
  });

  it('rejects a source whose artifact type has no renderer registration', async () => {
    const sourcePath = join(outDir, 'unregistered.source.json');
    writeFileSync(
      sourcePath,
      JSON.stringify({
        schema_version: 1,
        artifact_type: 'unregistered-kind',
        payload: { title: 'x' },
      }),
    );
    const buildPromise = build({
      sourceRef: { kind: 'inline', path: sourcePath },
      outputPath: join(outDir, 'unregistered.html'),
      formatId: 'html',
      createdAtIso: CREATED_AT,
      context: context(),
    });
    await expect(buildPromise).rejects.toThrow(ArtifactError);
  });
});
