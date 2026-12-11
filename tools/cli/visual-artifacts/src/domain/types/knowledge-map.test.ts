import { describe, expect, it } from 'vitest';

import {
  knowledgeMapArtifactType,
  parseKnowledgeMapPayload,
  type KnowledgeMapPayload,
} from './knowledge-map';

const FIXTURE = parseKnowledgeMapPayload(knowledgeMapArtifactType.fixtures[0]);

const PUBLICATION_NODE = FIXTURE.nodes[0];
const SIDECAR_NODE = FIXTURE.nodes[1];
if (PUBLICATION_NODE === undefined || SIDECAR_NODE === undefined) {
  throw new Error('knowledge-map fixture is missing its nodes');
}

function payloadWith(overrides: Partial<KnowledgeMapPayload>): unknown {
  return { ...FIXTURE, ...overrides };
}

function withNode(
  index: number,
  overrides: Partial<KnowledgeMapPayload['nodes'][number]>,
): unknown {
  return payloadWith({
    nodes: FIXTURE.nodes.map((node, position) =>
      position === index ? { ...node, ...overrides } : node,
    ),
  });
}

describe('knowledge-map payload contract', () => {
  it('declares payload schema version 1', () => {
    expect(knowledgeMapArtifactType.typeId).toBe('knowledge-map');
    expect(knowledgeMapArtifactType.payloadSchemaVersion).toBe(1);
  });

  it('accepts its own fixture payload', () => {
    expect(() => parseKnowledgeMapPayload(FIXTURE)).not.toThrow();
  });

  it('rejects an unknown artifact kind', () => {
    expect(() =>
      parseKnowledgeMapPayload(withNode(0, { kind: 'repository' as never })),
    ).toThrow(/does not match its schema/u);
  });

  it('rejects an unknown artifact status', () => {
    expect(() =>
      parseKnowledgeMapPayload(withNode(0, { status: 'archived' as never })),
    ).toThrow(/does not match its schema/u);
  });

  it('rejects an unknown relation kind', () => {
    expect(() =>
      parseKnowledgeMapPayload(
        payloadWith({
          edges: [
            {
              from: PUBLICATION_NODE.id,
              to: SIDECAR_NODE.id,
              kind: 'uses' as never,
            },
          ],
        }),
      ),
    ).toThrow(/does not match its schema/u);
  });

  it('rejects a node id that is not a semantic id', () => {
    expect(() =>
      parseKnowledgeMapPayload(withNode(0, { id: 'sidecar' })),
    ).toThrow(/does not match its schema/u);
  });

  it('rejects a source without a symbol', () => {
    expect(() =>
      parseKnowledgeMapPayload(
        withNode(0, {
          sources: [{ path: 'src/sidecar.ts' } as never],
        }),
      ),
    ).toThrow(/does not match its schema/u);
  });

  it('accepts a node without sources', () => {
    expect(() =>
      parseKnowledgeMapPayload(withNode(0, { sources: undefined })),
    ).not.toThrow();
  });

  it('rejects a payload with no nodes', () => {
    expect(() => parseKnowledgeMapPayload(payloadWith({ nodes: [] }))).toThrow(
      /does not match its schema/u,
    );
  });
});

describe('knowledge-map reference invariants', () => {
  it('rejects duplicate node ids', () => {
    expect(() =>
      parseKnowledgeMapPayload(
        payloadWith({ nodes: [...FIXTURE.nodes, PUBLICATION_NODE] }),
      ),
    ).toThrow(
      'nodes/2/id node id "visual-artifacts:aggregate:artifact-publication" is used more than once',
    );
  });

  it('rejects an edge whose source does not match any node', () => {
    expect(() =>
      parseKnowledgeMapPayload(
        payloadWith({
          edges: [
            {
              from: 'visual-artifacts:aggregate:ghost',
              to: SIDECAR_NODE.id,
              kind: 'contains',
            },
          ],
        }),
      ),
    ).toThrow(
      'edges/0/from "visual-artifacts:aggregate:ghost" does not match any node id',
    );
  });

  it('rejects an edge whose target does not match any node', () => {
    expect(() =>
      parseKnowledgeMapPayload(
        payloadWith({
          edges: [
            {
              from: PUBLICATION_NODE.id,
              to: 'visual-artifacts:entity:ghost',
              kind: 'contains',
            },
          ],
        }),
      ),
    ).toThrow(
      'edges/0/to "visual-artifacts:entity:ghost" does not match any node id',
    );
  });
});
