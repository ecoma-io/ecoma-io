import { describe, expect, it } from 'vitest';

import {
  CODE_QUALITY_PAYLOAD_SCHEMA,
  codeQualityReportArtifactType,
  parseCodeQualityReportPayload,
  type CodeQualityReportPayload,
} from './code-quality-report';
import { ajv } from '../schemas';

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
