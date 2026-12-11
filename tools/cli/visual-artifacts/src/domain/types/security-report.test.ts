import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  ENG_SECURITY_BOUNDARY_UNKNOWN,
  ENG_SECURITY_CVSS_MISMATCH,
  ENG_SECURITY_EXPLOIT_EVIDENCE_MISSING,
  ENG_SECURITY_THREAT_FINDING_UNKNOWN,
} from '../codes';
import {
  parseSecurityReportPayload,
  securityReportArtifactType,
  SECURITY_PAYLOAD_SCHEMA,
  type SecurityReportPayload,
} from './security-report';
import type { ContentCheck } from '../types';
import { ajv } from '../schemas';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../../../..');

function fixture(): SecurityReportPayload {
  return structuredClone(
    securityReportArtifactType.fixtures[0],
  ) as SecurityReportPayload;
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
  const check = securityReportArtifactType.contentChecks?.find(
    (entry: ContentCheck) => entry.id === id,
  );
  if (check === undefined) {
    throw new Error(`missing content check ${id}`);
  }
  return [...(await check.check(payload, { workspaceRoot: WORKSPACE_ROOT }))];
}

function codesOf(findings: { code: string }[]): string[] {
  return findings.map((entry) => entry.code);
}

describe('security report schema', () => {
  it('ships a fixture payload that passes its own schema', () => {
    expect(() =>
      parseSecurityReportPayload(securityReportArtifactType.fixtures[0]),
    ).not.toThrow();
  });

  it('rejects unknown envelope properties', () => {
    const payload = { ...fixture(), tool: 'opengrep' };
    expect(ajv.validate(SECURITY_PAYLOAD_SCHEMA, payload)).toBe(false);
  });

  it('rejects a wrong kind literal', () => {
    const payload = { ...fixture(), kind: 'report' };
    expect(ajv.validate(SECURITY_PAYLOAD_SCHEMA, payload)).toBe(false);
  });

  it('rejects missing coverage', () => {
    const payload = fixture() as unknown as Record<string, unknown>;
    delete payload.coverage;
    expect(ajv.validate(SECURITY_PAYLOAD_SCHEMA, payload)).toBe(false);
  });

  it('rejects malformed CWE identifiers at the schema boundary', () => {
    const payload = structuredClone(fixture()) as unknown as {
      findings: { cwe?: string }[];
    };
    at(payload.findings, 0).cwe = 'CWE79';
    expect(ajv.validate(SECURITY_PAYLOAD_SCHEMA, payload)).toBe(false);
  });

  it('rejects ASVS references outside the requirement form', () => {
    const payload = structuredClone(fixture()) as unknown as {
      findings: { asvs_refs?: string[] }[];
    };
    at(payload.findings, 0).asvs_refs = ['5.0.0-1.2.1'];
    expect(ajv.validate(SECURITY_PAYLOAD_SCHEMA, payload)).toBe(false);
  });
});

describe('security report semantics check', () => {
  it('rejects a threat that references an unknown trust boundary', async () => {
    const payload = fixture() as unknown as {
      threat_analysis: { threats: { boundary_ids: string[] }[] };
    };
    at(payload.threat_analysis.threats, 0).boundary_ids = ['ghost-boundary'];
    const findings = await runCheck('security-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_SECURITY_BOUNDARY_UNKNOWN]);
  });

  it('rejects a threat that references an unknown finding', async () => {
    const payload = fixture() as unknown as {
      threat_analysis: { threats: { finding_ids?: string[] }[] };
    };
    at(payload.threat_analysis.threats, 0).finding_ids = ['ghost-finding'];
    const findings = await runCheck('security-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_SECURITY_THREAT_FINDING_UNKNOWN]);
  });

  it('requires exploit evidence for demonstrated exploitability', async () => {
    const payload = fixture() as unknown as {
      findings: { exploitability?: Record<string, unknown> }[];
    };
    at(payload.findings, 0).exploitability = { state: 'demonstrated' };
    const findings = await runCheck('security-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_SECURITY_EXPLOIT_EVIDENCE_MISSING]);
  });

  it('requires the cvss vector version to match the declared version', async () => {
    const payload = fixture() as unknown as {
      findings: { cvss?: Record<string, unknown> }[];
    };
    at(payload.findings, 0).cvss = {
      version: '4.0',
      vector: 'CVSS:3.1/AV:N/AC:L',
    };
    const findings = await runCheck('security-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_SECURITY_CVSS_MISMATCH]);
  });
});
