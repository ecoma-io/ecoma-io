import { describe, expect, it } from 'vitest';

import {
  dependencyAuditArtifactType,
  DEPENDENCY_PAYLOAD_SCHEMA,
  parseDependencyAuditPayload,
  type DependencyAuditPayload,
} from './dependency-audit';
import { ajv } from '../schemas';

function fixture(): DependencyAuditPayload {
  return structuredClone(
    dependencyAuditArtifactType.fixtures[0],
  ) as DependencyAuditPayload;
}

function vulnerability(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    advisory_id: 'CVE-2021-44228',
    package: 'log4j-core',
    installed_version: '2.14.1',
    severity: 'critical',
    severity_source: 'tool',
    analysis_state: 'not-set',
    reachability: 'unknown',
    evidence: [
      { kind: 'file', ref: 'pnpm-lock.yaml', path: 'pnpm-lock.yaml', line: 1 },
    ],
    ...overrides,
  };
}

describe('dependency audit schema', () => {
  it('ships a fixture payload that passes its own schema', () => {
    expect(() =>
      parseDependencyAuditPayload(dependencyAuditArtifactType.fixtures[0]),
    ).not.toThrow();
  });

  it('rejects unknown envelope properties', () => {
    const payload = { ...fixture(), scanned_at: '2026-12-10' };
    expect(ajv.validate(DEPENDENCY_PAYLOAD_SCHEMA, payload)).toBe(false);
  });

  it('rejects an inventory without lockfiles', () => {
    const payload = fixture();
    (payload as unknown as { inventory: Record<string, unknown> }).inventory = {
      counts: { pnpm: 1 },
    };
    expect(ajv.validate(DEPENDENCY_PAYLOAD_SCHEMA, payload)).toBe(false);
  });

  it('rejects advisory ids that are neither CVE nor GHSA', () => {
    const payload = fixture() as unknown as { vulnerabilities?: unknown[] };
    payload.vulnerabilities = [
      vulnerability({ advisory_id: 'RUSTSEC-2021-1' }),
    ];
    expect(ajv.validate(DEPENDENCY_PAYLOAD_SCHEMA, payload)).toBe(false);
  });

  it('rejects analysis states outside the closed list', () => {
    const payload = fixture() as unknown as { vulnerabilities?: unknown[] };
    payload.vulnerabilities = [vulnerability({ analysis_state: 'ignored' })];
    expect(ajv.validate(DEPENDENCY_PAYLOAD_SCHEMA, payload)).toBe(false);
  });
});
