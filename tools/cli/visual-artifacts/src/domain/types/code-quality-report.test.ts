import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  ENG_QUALITY_FINDING_UNKNOWN,
  ENG_QUALITY_MEASUREMENT_CONTRADICTION,
  ENG_QUALITY_MEASUREMENT_EVIDENCE_MISSING,
  ENG_QUALITY_TREND_BASELINE_MISSING,
  ENG_QUALITY_TREND_DIRECTION_MISMATCH,
} from '../codes';
import {
  CODE_QUALITY_PAYLOAD_SCHEMA,
  codeQualityReportArtifactType,
  parseCodeQualityReportPayload,
  type CodeQualityReportPayload,
} from './code-quality-report';
import { ajv } from '../schemas';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../../../..');

function fixture(): CodeQualityReportPayload {
  return structuredClone(
    codeQualityReportArtifactType.fixtures[0],
  ) as CodeQualityReportPayload;
}

function at<T>(list: readonly T[], index: number): T {
  const value = list[index];
  if (value === undefined) {
    throw new Error(`fixture list has no item at index ${index}`);
  }
  return value;
}

async function runCheck(
  id: string,
  payload: unknown,
): Promise<{ code: string; path?: string; severity: string }[]> {
  const check = codeQualityReportArtifactType.contentChecks?.find(
    (entry) => entry.id === id,
  );
  if (check === undefined) {
    throw new Error(`missing content check ${id}`);
  }
  return [...(await check.check(payload, { workspaceRoot: WORKSPACE_ROOT }))];
}

function codesOf(findings: { code: string }[]): string[] {
  return findings.map((entry) => entry.code);
}

describe('code quality report schema', () => {
  it('ships a fixture payload that passes its own schema', () => {
    expect(() =>
      parseCodeQualityReportPayload(codeQualityReportArtifactType.fixtures[0]),
    ).not.toThrow();
  });

  it('rejects unknown envelope properties', () => {
    const payload = { ...fixture(), generated_at: '2026-12-10' };
    expect(ajv.validate(CODE_QUALITY_PAYLOAD_SCHEMA, payload)).toBe(false);
  });

  it('rejects reports without measurements', () => {
    const payload = fixture() as unknown as Record<string, unknown>;
    delete payload.measurements;
    expect(ajv.validate(CODE_QUALITY_PAYLOAD_SCHEMA, payload)).toBe(false);
  });

  it('rejects measurement metrics outside kebab-case', () => {
    const payload = fixture() as unknown as {
      measurements: { metric: string }[];
    };
    at(payload.measurements, 0).metric = 'Lint Errors';
    expect(ajv.validate(CODE_QUALITY_PAYLOAD_SCHEMA, payload)).toBe(false);
  });

  it('rejects trend directions outside the closed list', () => {
    const payload = fixture() as unknown as { trends?: unknown[] };
    payload.trends = [
      {
        metric: 'lint-errors',
        baseline_artifact: 'reports/baseline.html',
        baseline_value: 2,
        current_value: 0,
        direction: 'better',
      },
    ];
    expect(ajv.validate(CODE_QUALITY_PAYLOAD_SCHEMA, payload)).toBe(false);
  });
});

describe('code quality report content gates', () => {
  it('accepts the shipped fixture through every content check', async () => {
    for (const check of codeQualityReportArtifactType.contentChecks ?? []) {
      const findings = await check.check(fixture(), {
        workspaceRoot: WORKSPACE_ROOT,
      });
      expect(findings, `check ${check.id}`).toEqual([]);
    }
  });

  it('requires value, source and evidence for measured statuses', async () => {
    const payload = fixture() as unknown as {
      measurements: Record<string, unknown>[];
    };
    payload.measurements = [
      { project: 'p', metric: 'lint-errors', status: 'measured' },
    ];
    const findings = await runCheck('quality-semantics', payload);
    expect(codesOf(findings)).toEqual([
      ENG_QUALITY_MEASUREMENT_EVIDENCE_MISSING,
    ]);
    expect(findings[0]?.path).toBe('measurements/p/lint-errors');
  });

  it('rejects values and sources on unmeasured statuses', async () => {
    const payload = fixture() as unknown as {
      measurements: Record<string, unknown>[];
    };
    payload.measurements = [
      {
        project: 'p',
        metric: 'duplication',
        status: 'not-measured',
        value: 0,
      },
    ];
    const findings = await runCheck('quality-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_QUALITY_MEASUREMENT_CONTRADICTION]);
  });

  it('requires trend baselines to exist', async () => {
    const payload = fixture() as unknown as { trends?: unknown[] };
    payload.trends = [
      {
        metric: 'lint-errors',
        baseline_artifact: 'reports/absent.html',
        baseline_value: 2,
        current_value: 0,
        direction: 'improved',
      },
    ];
    const findings = await runCheck('quality-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_QUALITY_TREND_BASELINE_MISSING]);
    expect(findings[0]?.path).toBe('trends/0/baseline_artifact');
  });

  it('rejects flat directions over different numeric values', async () => {
    const payload = fixture() as unknown as { trends?: unknown[] };
    payload.trends = [
      {
        metric: 'lint-errors',
        baseline_artifact: 'package.json',
        baseline_value: 2,
        current_value: 0,
        direction: 'flat',
      },
    ];
    const findings = await runCheck('quality-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_QUALITY_TREND_DIRECTION_MISMATCH]);
  });

  it('rejects regressed directions over equal numeric values', async () => {
    const payload = fixture() as unknown as { trends?: unknown[] };
    payload.trends = [
      {
        metric: 'lint-errors',
        baseline_artifact: 'package.json',
        baseline_value: 0,
        current_value: 0,
        direction: 'regressed',
      },
    ];
    const findings = await runCheck('quality-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_QUALITY_TREND_DIRECTION_MISMATCH]);
  });

  it('rejects hotspots and testing gaps that reference unknown findings', async () => {
    const payload = fixture() as unknown as {
      hotspots: { finding_ids?: string[] }[];
      testing_gaps: { finding_ids?: string[] }[];
    };
    at(payload.hotspots, 0).finding_ids = ['ghost-finding'];
    at(payload.testing_gaps, 0).finding_ids = ['ghost-finding'];
    const findings = await runCheck('quality-semantics', payload);
    expect(codesOf(findings)).toEqual([
      ENG_QUALITY_FINDING_UNKNOWN,
      ENG_QUALITY_FINDING_UNKNOWN,
    ]);
  });

  it('resolves measurement evidence under the measurements label', async () => {
    const payload = fixture() as unknown as {
      measurements: { evidence?: unknown[] }[];
    };
    at(payload.measurements, 0).evidence = [
      { kind: 'file', ref: 'src/absent.ts', path: 'src/absent.ts' },
    ];
    const findings = await runCheck('measurement-evidence', payload);
    expect(codesOf(findings)).toEqual(['VA-REPORT-EVIDENCE-FILE-MISSING']);
    expect(findings[0]?.path).toBe('measurements/0/evidence/0');
  });

  it('resolves hotspot and testing gap evidence under their labels', async () => {
    const payload = fixture() as unknown as {
      hotspots: { evidence?: unknown[] }[];
      testing_gaps: { evidence?: unknown[] }[];
    };
    at(payload.hotspots, 0).evidence = [
      { kind: 'file', ref: 'src/absent.ts', path: 'src/absent.ts' },
    ];
    at(payload.testing_gaps, 0).evidence = [
      { kind: 'file', ref: 'src/absent.ts', path: 'src/absent.ts' },
    ];
    expect((await runCheck('hotspot-evidence', payload))[0]?.path).toBe(
      'hotspots/0/evidence/0',
    );
    expect((await runCheck('testing-gap-evidence', payload))[0]?.path).toBe(
      'testing-gaps/0/evidence/0',
    );
  });
});
