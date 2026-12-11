import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  knowledgeMapArtifactType,
  parseKnowledgeMapPayload,
} from '../src/domain/types/knowledge-map';
import { knowledgeGraphSourceAdapter } from '../src/sources/knowledge-graph';

let root: string;

function writeArtifact(
  directory: string,
  fileName: string,
  yaml: string,
): void {
  writeFileSync(join(root, directory, fileName), yaml);
}

function provenanceYaml(): string {
  return [
    'provenance:',
    '  origin: authored',
    '  author: agent',
    '  createdAt: 2026-12-10',
    '  approval:',
    "    approvedBy: 'John Martin'",
    "    approvedAt: '2026-12-11'",
  ].join('\n');
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'visual-artifacts-knowledge-graph-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(
    join(root, 'src', 'publish.ts'),
    'export function publish(): void {}\n',
  );
  for (const directory of ['artifacts', 'broken', 'empty']) {
    mkdirSync(join(root, directory), { recursive: true });
  }
  writeArtifact(
    'artifacts',
    'publication.yaml',
    [
      'id: kg-test:aggregate:publication',
      'kind: aggregate',
      'title: Publication',
      'context: kg-test',
      'status: approved',
      'summary: Publishes an artifact and its sidecar as one pair.',
      'relations:',
      '  - type: contains',
      '    target: kg-test:entity:sidecar',
      '    provenance:',
      '      origin: authored',
      '      author: agent',
      '      recordedAt: 2026-12-10',
      'sourceMappings:',
      '  - role: implementation',
      '    path: src/publish.ts',
      '    symbol: publish',
      provenanceYaml(),
      '',
    ].join('\n'),
  );
  writeArtifact(
    'artifacts',
    'sidecar.yaml',
    [
      'id: kg-test:entity:sidecar',
      'kind: entity',
      'title: Sidecar',
      'context: kg-test',
      'status: approved',
      'summary: Carries the output digest.',
      'relations: []',
      'sourceMappings:',
      '  - role: implementation',
      '    path: src/publish.ts',
      '    symbol: publish',
      provenanceYaml(),
      '',
    ].join('\n'),
  );
  writeArtifact('broken', 'invalid.yaml', 'id: [unclosed\n');
  writeArtifact(
    'broken',
    'a.yaml',
    [
      'id: kg-test:term:alpha',
      'kind: term',
      'title: Alpha',
      'context: kg-test',
      'status: draft',
      'summary: First copy.',
      'relations: []',
      'sourceMappings: []',
      provenanceYaml(),
      '',
    ].join('\n'),
  );
  writeArtifact(
    'broken',
    'a-copy.yaml',
    [
      'id: kg-test:term:alpha',
      'kind: term',
      'title: Alpha again',
      'context: kg-test',
      'status: draft',
      'summary: Second copy.',
      'relations: []',
      'sourceMappings: []',
      provenanceYaml(),
      '',
    ].join('\n'),
  );
  writeArtifact(
    'broken',
    'dangling.yaml',
    [
      'id: kg-test:term:dangling',
      'kind: term',
      'title: Dangling',
      'context: kg-test',
      'status: draft',
      'summary: Points nowhere.',
      'relations:',
      '  - type: references',
      '    target: kg-test:entity:ghost',
      'sourceMappings: []',
      provenanceYaml(),
      '',
    ].join('\n'),
  );
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('knowledge-graph source adapter', () => {
  it('builds a sorted knowledge-map payload from valid artifact yaml', async () => {
    const output = await knowledgeGraphSourceAdapter.load(
      { kind: 'knowledge-graph', path: 'artifacts' },
      { workspaceRoot: root, log: () => undefined },
    );
    const wrapper = output.payload as {
      schema_version: number;
      artifact_type: string;
      payload: unknown;
    };
    expect(wrapper.schema_version).toBe(1);
    expect(wrapper.artifact_type).toBe('knowledge-map');
    const payload = parseKnowledgeMapPayload(wrapper.payload);
    expect(payload.title).toBe('Knowledge graph');
    expect(payload.nodes.map((node) => node.id)).toEqual([
      'kg-test:aggregate:publication',
      'kg-test:entity:sidecar',
    ]);
    expect(payload.nodes[0]).toMatchObject({
      label: 'Publication',
      kind: 'aggregate',
      context: 'kg-test',
      status: 'approved',
    });
    expect(payload.nodes[0]?.sources).toEqual([
      { path: 'src/publish.ts', symbol: 'publish', role: 'implementation' },
    ]);
    expect(payload.edges).toEqual([
      {
        from: 'kg-test:aggregate:publication',
        to: 'kg-test:entity:sidecar',
        kind: 'contains',
      },
    ]);
    expect(output.fingerprint).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(output.findings).toEqual([]);
  });

  it('reports invalid yaml, duplicate ids and dangling relations as error findings', async () => {
    const output = await knowledgeGraphSourceAdapter.load(
      { kind: 'knowledge-graph', path: 'broken' },
      { workspaceRoot: root, log: () => undefined },
    );
    const byCode = new Map<string, { path?: string; message: string }[]>();
    for (const finding of output.findings ?? []) {
      const list = byCode.get(finding.code) ?? [];
      list.push({ path: finding.path, message: finding.message });
      byCode.set(finding.code, list);
    }
    expect(byCode.get('VA-KNOWLEDGE-GRAPH-FILE-INVALID')).toHaveLength(1);
    expect(
      byCode.get('VA-KNOWLEDGE-GRAPH-ID-DUPLICATE')?.[0]?.message,
    ).toContain('a-copy.yaml');
    expect(
      byCode.get('VA-KNOWLEDGE-GRAPH-RELATION-UNRESOLVED')?.[0]?.message,
    ).toContain('kg-test:entity:ghost');
  });

  it('errors when the directory holds no valid artifacts', async () => {
    const output = await knowledgeGraphSourceAdapter.load(
      { kind: 'knowledge-graph', path: 'empty' },
      { workspaceRoot: root, log: () => undefined },
    );
    expect(output.findings?.map((finding) => finding.code)).toEqual([
      'VA-KNOWLEDGE-GRAPH-EMPTY',
    ]);
  });
});

describe('knowledge-map source-symbol content check', () => {
  it('passes when every cited symbol is declared in the cited file', async () => {
    const output = await knowledgeGraphSourceAdapter.load(
      { kind: 'knowledge-graph', path: 'artifacts' },
      { workspaceRoot: root, log: () => undefined },
    );
    const check = knowledgeMapArtifactType.contentChecks?.[0];
    expect(check).toBeDefined();
    const wrapper = output.payload as { payload: unknown };
    const findings = await check?.check(wrapper.payload, {
      workspaceRoot: root,
    });
    expect(findings).toEqual([]);
  });

  it('errors when a cited symbol is not declared in the cited file', async () => {
    const check = knowledgeMapArtifactType.contentChecks?.[0];
    const findings = await check?.check(
      parseKnowledgeMapPayload(knowledgeMapArtifactType.fixtures[0]),
      { workspaceRoot: '/definitely-not-the-workspace' },
    );
    const codes = (findings ?? []).map((finding) => finding.code);
    expect(codes).toContain('VA-REPORT-EVIDENCE-FILE-MISSING');
  });
});
