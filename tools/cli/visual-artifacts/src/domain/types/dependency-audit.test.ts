import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  ENG_DEP_ANALYSIS_RATIONALE_MISSING,
  ENG_DEP_CVSS_MISSING,
  ENG_DEP_FINDING_UNKNOWN,
  ENG_DEP_LICENSE_RATIONALE_MISSING,
  ENG_DEP_LOCKFILE_HASH_MISMATCH,
  ENG_DEP_LOCKFILE_MISSING,
  ENG_DEP_REACHABILITY_EVIDENCE_MISSING,
} from '../codes';
import {
  dependencyAuditArtifactType,
  DEPENDENCY_PAYLOAD_SCHEMA,
  parseDependencyAuditPayload,
  type DependencyAuditPayload,
} from './dependency-audit';
import { ajv } from '../schemas';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../../../..');

function fixture(): DependencyAuditPayload {
  return structuredClone(
    dependencyAuditArtifactType.fixtures[0],
  ) as DependencyAuditPayload;
}

function at<T>(list: readonly T[], index: number): T {
  const value = list[index];
  if (value === undefined) {
    throw new Error(`fixture list has no item at index ${index}`);
  }
  return value;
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

async function runCheck(
  id: string,
  payload: unknown,
): Promise<{ code: string; path?: string; severity: string }[]> {
  const check = dependencyAuditArtifactType.contentChecks?.find(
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

describe('dependency audit content gates', () => {
  it('accepts the shipped fixture through every content check', async () => {
    for (const check of dependencyAuditArtifactType.contentChecks ?? []) {
      const findings = await check.check(fixture(), {
        workspaceRoot: WORKSPACE_ROOT,
      });
      expect(findings, `check ${check.id}`).toEqual([]);
    }
  });

  it('rejects lockfiles that do not exist under the workspace root', async () => {
    const payload = fixture() as unknown as {
      inventory: { lockfiles: { path: string }[] };
    };
    at(payload.inventory.lockfiles, 0).path = 'absent.lock';
    const findings = await runCheck('dependency-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_DEP_LOCKFILE_MISSING]);
    expect(findings[0]?.path).toBe('inventory/lockfiles/0/path');
  });

  it('rejects lockfile hashes that do not match the file content', async () => {
    const payload = fixture() as unknown as {
      inventory: { lockfiles: { sha256?: string }[] };
    };
    at(payload.inventory.lockfiles, 0).sha256 = 'b'.repeat(64);
    const findings = await runCheck('dependency-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_DEP_LOCKFILE_HASH_MISMATCH]);
    expect(findings[0]?.path).toBe('inventory/lockfiles/0/sha256');
  });

  it('requires a cvss block when severity comes from the advisory vector', async () => {
    const payload = fixture() as unknown as { vulnerabilities?: unknown[] };
    payload.vulnerabilities = [
      vulnerability({ severity_source: 'advisory-cvss' }),
    ];
    const findings = await runCheck('dependency-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_DEP_CVSS_MISSING]);
  });

  it('requires file or artifact evidence for reachable advisories', async () => {
    const payload = fixture() as unknown as { vulnerabilities?: unknown[] };
    payload.vulnerabilities = [
      vulnerability({
        severity_source: 'advisory-cvss',
        cvss: { vector: 'CVSS:4.0/AV:N', base_score: 9.8 },
        reachability: 'reachable',
        evidence: [{ kind: 'command', ref: 'pnpm audit' }],
      }),
    ];
    const findings = await runCheck('dependency-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_DEP_REACHABILITY_EVIDENCE_MISSING]);
  });

  it('requires a rationale for false-positive and not-affected analyses', async () => {
    const payload = fixture() as unknown as { vulnerabilities?: unknown[] };
    payload.vulnerabilities = [
      vulnerability({ analysis_state: 'false-positive' }),
      vulnerability({ analysis_state: 'not-affected' }),
    ];
    const findings = await runCheck('dependency-semantics', payload);
    expect(codesOf(findings)).toEqual([
      ENG_DEP_ANALYSIS_RATIONALE_MISSING,
      ENG_DEP_ANALYSIS_RATIONALE_MISSING,
    ]);
  });

  it('requires a rationale for review and forbidden licenses', async () => {
    const payload = fixture() as unknown as { licenses?: unknown[] };
    payload.licenses = [
      { package: 'left-pad', license: 'WTFPL', policy: 'forbidden' },
      { package: 'some-lib', license: 'GPL-3.0-only', policy: 'review' },
      { package: 'mit-lib', license: 'MIT', policy: 'allowed' },
    ];
    const findings = await runCheck('dependency-semantics', payload);
    expect(codesOf(findings)).toEqual([
      ENG_DEP_LICENSE_RATIONALE_MISSING,
      ENG_DEP_LICENSE_RATIONALE_MISSING,
    ]);
  });

  it('rejects upgrade plans that reference unknown findings', async () => {
    const payload = fixture() as unknown as { upgrade_plan?: unknown[] };
    payload.upgrade_plan = [
      {
        package: 'left-pad',
        from: '1.0.0',
        to: '1.3.0',
        rationale: 'Removes a transitive advisory.',
        blocking_findings: ['ghost-finding'],
      },
    ];
    const findings = await runCheck('dependency-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_DEP_FINDING_UNKNOWN]);
    expect(findings[0]?.path).toBe('upgrade_plan/left-pad/blocking_findings');
  });

  it('resolves license and supply chain evidence under their labels', async () => {
    const payload = fixture() as unknown as {
      licenses?: unknown[];
      supply_chain?: { evidence?: unknown[] }[];
    };
    payload.licenses = [
      {
        package: 'mit-lib',
        license: 'MIT',
        policy: 'allowed',
        evidence: [
          { kind: 'file', ref: 'src/absent.ts', path: 'src/absent.ts' },
        ],
      },
    ];
    at(payload.supply_chain ?? [], 0).evidence = [
      { kind: 'file', ref: 'src/absent.ts', path: 'src/absent.ts' },
    ];
    const licenseFindings = await runCheck('license-evidence', payload);
    expect(licenseFindings[0]?.path).toBe('licenses/0/evidence/0');
    const supplyFindings = await runCheck('supply-chain-evidence', payload);
    expect(supplyFindings[0]?.path).toBe('supply-chain/0/evidence/0');
  });
});
