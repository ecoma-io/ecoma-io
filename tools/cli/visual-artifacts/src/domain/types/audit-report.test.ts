import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  ENG_AUDIT_CONTROL_EVIDENCE_FORBIDDEN,
  ENG_AUDIT_CONTROL_EVIDENCE_MISSING,
  ENG_AUDIT_CONTROL_EXCEPTION_UNKNOWN,
  ENG_AUDIT_CONTROL_FINDING_UNKNOWN,
  ENG_AUDIT_CONTROL_ID_INVALID,
  ENG_AUDIT_EXCEPTION_RATIONALE_MISSING,
  ENG_AUDIT_HISTORY_REF_MISSING,
  ENG_AUDIT_SUPERSEDES_MISSING,
} from '../codes';
import {
  auditReportArtifactType,
  AUDIT_PAYLOAD_SCHEMA,
  parseAuditReportPayload,
  type AuditReportPayload,
} from './audit-report';
import { ajv } from '../schemas';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../../../..');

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

async function runCheck(
  id: string,
  payload: unknown,
): Promise<{ code: string; path?: string; severity: string }[]> {
  const check = auditReportArtifactType.contentChecks?.find(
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

describe('audit report content gates', () => {
  it('accepts the shipped fixture through every content check', async () => {
    for (const check of auditReportArtifactType.contentChecks ?? []) {
      const findings = await check.check(fixture(), {
        workspaceRoot: WORKSPACE_ROOT,
      });
      expect(findings, `check ${check.id}`).toEqual([]);
    }
  });

  it('requires evidence for satisfied, partial and violated controls', async () => {
    const payload = fixture() as unknown as {
      controls: { status: string; evidence?: unknown }[];
    };
    at(payload.controls, 0).status = 'violated';
    delete at(payload.controls, 0).evidence;
    const findings = await runCheck('audit-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_AUDIT_CONTROL_EVIDENCE_MISSING]);
    expect(findings[0]?.path).toBe('controls/v5.0.0-1.2.1');
  });

  it('forbids evidence on not-assessed controls', async () => {
    const payload = fixture() as unknown as {
      controls: { status: string; evidence?: unknown }[];
    };
    at(payload.controls, 3).status = 'not-assessed';
    at(payload.controls, 3).evidence = [
      { kind: 'file', ref: 'package.json', path: 'package.json', line: 1 },
    ];
    const findings = await runCheck('audit-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_AUDIT_CONTROL_EVIDENCE_FORBIDDEN]);
  });

  it('enforces ASVS-shaped control ids for the asvs framework', async () => {
    const payload = fixture() as unknown as {
      controls: { id: string }[];
    };
    at(payload.controls, 0).id = 'secure-encoding';
    const findings = await runCheck('audit-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_AUDIT_CONTROL_ID_INVALID]);
    expect(findings[0]?.path).toBe('controls/0/id');
  });

  it('rejects control findings that do not exist', async () => {
    const payload = fixture() as unknown as {
      controls: { finding_ids?: string[] }[];
    };
    at(payload.controls, 1).finding_ids = ['ghost-finding'];
    const findings = await runCheck('audit-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_AUDIT_CONTROL_FINDING_UNKNOWN]);
  });

  it('rejects control exceptions that do not exist', async () => {
    const payload = fixture() as unknown as {
      controls: { exception_id?: string }[];
    };
    at(payload.controls, 0).exception_id = 'ghost-exception';
    const findings = await runCheck('audit-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_AUDIT_CONTROL_EXCEPTION_UNKNOWN]);
  });

  it('rejects exceptions whose rationale is whitespace only', async () => {
    const payload = fixture() as unknown as {
      exceptions: { rationale: string }[];
    };
    at(payload.exceptions, 0).rationale = '   ';
    const findings = await runCheck('audit-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_AUDIT_EXCEPTION_RATIONALE_MISSING]);
  });

  it('gates exception expiry commits against the repository', async () => {
    const payload = fixture() as unknown as {
      exceptions: { expires_commit?: string }[];
    };
    at(payload.exceptions, 0).expires_commit = 'deadbee';
    const findings = await runCheck('audit-semantics', payload);
    expect(codesOf(findings)).toEqual(['VA-ENG-COMMIT-UNKNOWN']);
  });

  it('requires a sha256 or a commit on every history entry', async () => {
    const payload = fixture() as unknown as {
      history?: {
        artifact_path: string;
        artifact_sha256?: string;
        commit?: string;
      }[];
    };
    payload.history = [{ artifact_path: 'package.json' }];
    const findings = await runCheck('audit-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_AUDIT_HISTORY_REF_MISSING]);
    expect(findings[0]?.path).toBe('history/0');
  });

  it('requires history artifacts to exist under the workspace root', async () => {
    const payload = fixture() as unknown as {
      history?: {
        artifact_path: string;
        artifact_sha256?: string;
        commit?: string;
      }[];
    };
    payload.history = [
      {
        artifact_path: 'reports/absent.html',
        commit:
          '5f15cd098777511263d7b77644d3d09d51b68984a93860959d28f69d39882d83',
      },
    ];
    const findings = await runCheck('audit-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_AUDIT_HISTORY_REF_MISSING]);
    expect(findings[0]?.path).toBe('history/0/artifact_path');
  });

  it('requires supersedes to point at an existing artifact', async () => {
    const payload = fixture() as unknown as { supersedes?: string };
    payload.supersedes = 'reports/absent.html';
    const findings = await runCheck('audit-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_AUDIT_SUPERSEDES_MISSING]);
  });
});
