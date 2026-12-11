import { describe, expect, it } from 'vitest';

import {
  auditReportArtifactType,
  AUDIT_PAYLOAD_SCHEMA,
  parseAuditReportPayload,
  type AuditReportPayload,
} from './audit-report';
import { ajv } from '../schemas';

function fixture(): AuditReportPayload {
  return structuredClone(
    auditReportArtifactType.fixtures[0],
  ) as AuditReportPayload;
}

function at<T>(list: readonly T[], index: number): T {
  const value = list[index];
  if (value === undefined) {
    throw new Error(`fixture list has no item at index ${index}`);
  }
  return value;
}

describe('audit report schema', () => {
  it('ships a fixture payload that passes its own schema', () => {
    expect(() =>
      parseAuditReportPayload(auditReportArtifactType.fixtures[0]),
    ).not.toThrow();
  });

  it('rejects unknown envelope properties', () => {
    const payload = { ...fixture(), auditor: 'platform-team' };
    expect(ajv.validate(AUDIT_PAYLOAD_SCHEMA, payload)).toBe(false);
  });

  it('rejects reports without controls', () => {
    const payload = fixture() as unknown as Record<string, unknown>;
    delete payload.controls;
    expect(ajv.validate(AUDIT_PAYLOAD_SCHEMA, payload)).toBe(false);
  });

  it('rejects control statuses outside the closed list', () => {
    const payload = fixture() as unknown as {
      controls: { status: string }[];
    };
    at(payload.controls, 0).status = 'unknown-yet';
    expect(ajv.validate(AUDIT_PAYLOAD_SCHEMA, payload)).toBe(false);
  });
});
