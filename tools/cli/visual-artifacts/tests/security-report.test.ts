import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  securityReportArtifactType,
  type SecurityReportPayload,
} from '../src/domain/types/security-report';
import type { ContentCheck } from '../src/domain/types';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');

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

describe('security report content gates', () => {
  it('accepts the shipped fixture through every content check', async () => {
    for (const check of securityReportArtifactType.contentChecks ?? []) {
      const findings = await check.check(fixture(), {
        workspaceRoot: WORKSPACE_ROOT,
      });
      expect(findings, `check ${check.id}`).toEqual([]);
    }
  });

  it('resolves exploitability evidence under the finding path', async () => {
    const payload = fixture() as unknown as {
      findings: { exploitability?: Record<string, unknown> }[];
    };
    at(payload.findings, 0).exploitability = {
      state: 'theoretical',
      evidence: [{ kind: 'file', ref: 'src/absent.ts', path: 'src/absent.ts' }],
    };
    const findings = await runCheck('exploitability-evidence', payload);
    expect(codesOf(findings)).toEqual(['VA-REPORT-EVIDENCE-FILE-MISSING']);
    expect(findings[0]?.path).toBe(
      'findings/csp-inline-script-model/exploitability/evidence/0',
    );
  });

  it('resolves attack surface evidence under the attack-surface label', async () => {
    const payload = fixture() as unknown as {
      attack_surface: { evidence: unknown[] }[];
    };
    at(payload.attack_surface, 0).evidence = [
      { kind: 'file', ref: 'src/absent.ts', path: 'src/absent.ts' },
    ];
    const findings = await runCheck('attack-surface-evidence', payload);
    expect(codesOf(findings)).toEqual(['VA-REPORT-EVIDENCE-FILE-MISSING']);
    expect(findings[0]?.path).toBe(
      'attack-surface/inline-build-source/evidence/0',
    );
  });

  it('fails the subject commit check for an unknown commit', async () => {
    const payload = fixture() as unknown as {
      subject: { commit: string };
    };
    payload.subject.commit = '0000000';
    const findings = await runCheck('subject-commit', payload);
    expect(codesOf(findings)).toEqual(['VA-ENG-COMMIT-UNKNOWN']);
    expect(findings[0]?.severity).toBe('error');
  });
});
