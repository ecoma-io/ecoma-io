import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  ENG_ARCH_FINDING_UNKNOWN,
  ENG_ARCH_PROJECT_UNKNOWN,
  ENG_ARCH_RULE_MISSING,
  ENG_ARCH_RULE_UNKNOWN,
  ENG_ARCH_SNAPSHOT_HASH_MISMATCH,
  ENG_ARCH_SNAPSHOT_INVALID,
} from '../codes';
import {
  architectureAssessmentArtifactType,
  ARCHITECTURE_PAYLOAD_SCHEMA,
  parseArchitectureAssessmentPayload,
  type ArchitectureAssessmentPayload,
} from './architecture-assessment';
import { ajv } from '../schemas';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../../../..');
let graphRoot: string;

beforeAll(() => {
  graphRoot = mkdtempSync(join(tmpdir(), 'visual-artifacts-graph-'));
  writeFileSync(
    join(graphRoot, 'graph.json'),
    JSON.stringify({ graph: { nodes: { alpha: {}, beta: {} } } }),
  );
  writeFileSync(join(graphRoot, 'broken.json'), '{not json');
});

afterAll(() => {
  rmSync(graphRoot, { recursive: true, force: true });
});

function fixture(): ArchitectureAssessmentPayload {
  return structuredClone(
    architectureAssessmentArtifactType.fixtures[0],
  ) as ArchitectureAssessmentPayload;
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
  workspaceRoot = WORKSPACE_ROOT,
): Promise<{ code: string; path?: string; severity: string }[]> {
  const check = architectureAssessmentArtifactType.contentChecks?.find(
    (entry) => entry.id === id,
  );
  if (check === undefined) {
    throw new Error(`missing content check ${id}`);
  }
  return [...(await check.check(payload, { workspaceRoot }))];
}

function codesOf(findings: { code: string }[]): string[] {
  return findings.map((entry) => entry.code);
}

describe('architecture assessment schema', () => {
  it('ships a fixture payload that passes its own schema', () => {
    expect(() =>
      parseArchitectureAssessmentPayload(
        architectureAssessmentArtifactType.fixtures[0],
      ),
    ).not.toThrow();
  });

  it('rejects unknown envelope properties', () => {
    const payload = { ...fixture(), graph_path: 'graph.json' };
    expect(ajv.validate(ARCHITECTURE_PAYLOAD_SCHEMA, payload)).toBe(false);
  });

  it('rejects a target model without rules', () => {
    const payload = fixture();
    (
      payload as unknown as { target_model: Record<string, unknown> }
    ).target_model = {
      layers: ['domain'],
    };
    expect(ajv.validate(ARCHITECTURE_PAYLOAD_SCHEMA, payload)).toBe(false);
  });

  it('rejects metrics with a negative value', () => {
    const payload = fixture() as unknown as { metrics?: unknown[] };
    payload.metrics = [
      {
        project: 'visual-artifacts-cli',
        metric: 'fan-in',
        value: -1,
        source: { tool: 'nx', version: '22' },
      },
    ];
    expect(ajv.validate(ARCHITECTURE_PAYLOAD_SCHEMA, payload)).toBe(false);
  });
});

describe('architecture assessment content gates', () => {
  it('accepts the shipped fixture through every content check', async () => {
    for (const check of architectureAssessmentArtifactType.contentChecks ??
      []) {
      const findings = await check.check(fixture(), {
        workspaceRoot: WORKSPACE_ROOT,
      });
      expect(findings, `check ${check.id}`).toEqual([]);
    }
  });

  it('requires rule ids for conformance and boundary violation findings', async () => {
    const payload = fixture() as unknown as {
      findings: { category: string; rule_id?: string }[];
    };
    at(payload.findings, 0).category = 'conformance';
    const findings = await runCheck('architecture-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_ARCH_RULE_MISSING]);
    expect(findings[0]?.path).toBe('findings/centralized-registration');
  });

  it('rejects rule ids that are not declared in the target model', async () => {
    const payload = fixture() as unknown as {
      findings: { category: string; rule_id?: string }[];
    };
    at(payload.findings, 0).category = 'boundary-violation';
    at(payload.findings, 0).rule_id = 'ghost-rule';
    const findings = await runCheck('architecture-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_ARCH_RULE_UNKNOWN]);
    expect(findings[0]?.path).toBe('findings/centralized-registration/rule_id');
  });

  it('rejects recommendations that reference unknown findings', async () => {
    const payload = fixture() as unknown as {
      recommendations: { finding_ids?: string[] }[];
    };
    at(payload.recommendations, 0).finding_ids = ['ghost-finding'];
    const findings = await runCheck('architecture-semantics', payload);
    expect(codesOf(findings)).toEqual([ENG_ARCH_FINDING_UNKNOWN]);
  });

  it('validates finding projects against the graph snapshot', async () => {
    const payload = fixture();
    (
      payload as unknown as { graph_snapshot: { path: string } }
    ).graph_snapshot = { path: 'graph.json' };
    (payload.findings[0] as unknown as { project: string }).project =
      'visual-artifacts-cli';
    const failing = await runCheck(
      'architecture-semantics',
      payload,
      graphRoot,
    );
    expect(codesOf(failing)).toEqual([ENG_ARCH_PROJECT_UNKNOWN]);
    expect(failing[0]?.path).toBe('findings/centralized-registration/project');
    (payload.findings[0] as unknown as { project: string }).project = 'alpha';
    expect(
      await runCheck('architecture-semantics', payload, graphRoot),
    ).toEqual([]);
  });

  it('validates metric projects against the graph snapshot', async () => {
    const payload = fixture() as unknown as {
      graph_snapshot: { path: string };
      metrics: unknown[];
    };
    payload.graph_snapshot = { path: 'graph.json' };
    payload.metrics = [
      {
        project: 'ghost-project',
        metric: 'fan-out',
        value: 3,
        source: { tool: 'nx', version: '22' },
      },
    ];
    const findings = await runCheck(
      'architecture-semantics',
      payload,
      graphRoot,
    );
    expect(codesOf(findings)).toEqual([ENG_ARCH_PROJECT_UNKNOWN]);
    expect(findings[0]?.path).toBe('metrics/0/project');
  });

  it('rejects graph snapshots with a mismatched sha256', async () => {
    const payload = fixture() as unknown as {
      graph_snapshot: { path: string; sha256: string };
    };
    payload.graph_snapshot = {
      path: 'graph.json',
      sha256: 'a'.repeat(64),
    };
    const findings = await runCheck(
      'architecture-semantics',
      payload,
      graphRoot,
    );
    expect(codesOf(findings)).toEqual([ENG_ARCH_SNAPSHOT_HASH_MISMATCH]);
    expect(findings[0]?.path).toBe('graph_snapshot/sha256');
  });

  it('rejects graph snapshots that are not valid nx graph JSON', async () => {
    const payload = fixture() as unknown as {
      graph_snapshot: { path: string };
    };
    payload.graph_snapshot = { path: 'broken.json' };
    const findings = await runCheck(
      'architecture-semantics',
      payload,
      graphRoot,
    );
    expect(codesOf(findings)).toEqual([ENG_ARCH_SNAPSHOT_INVALID]);
    expect(findings[0]?.path).toBe('graph_snapshot/path');
  });

  it('rejects graph snapshots that do not exist', async () => {
    const payload = fixture() as unknown as {
      graph_snapshot: { path: string };
    };
    payload.graph_snapshot = { path: 'absent.json' };
    const findings = await runCheck(
      'architecture-semantics',
      payload,
      graphRoot,
    );
    expect(codesOf(findings)).toEqual([ENG_ARCH_SNAPSHOT_INVALID]);
  });
});
