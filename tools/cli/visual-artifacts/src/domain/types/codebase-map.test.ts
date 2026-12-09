import { describe, expect, it } from 'vitest';

import { ArtifactError } from '../errors';
import {
  CODEBASE_MAP_AUTHORING_REF,
  codebaseMapArtifactType,
  parseCodebaseMapPayload,
} from './codebase-map';

const validPayload = parseCodebaseMapPayload(
  codebaseMapArtifactType.fixtures[0],
);

describe('codebase-map artifact type registration data', () => {
  it('declares payload schema version 2 and the contracts authoring ref', () => {
    expect(codebaseMapArtifactType.typeId).toBe('codebase-map');
    expect(codebaseMapArtifactType.payloadSchemaVersion).toBe(2);
    expect(codebaseMapArtifactType.authoringRef).toBe(
      CODEBASE_MAP_AUTHORING_REF,
    );
    expect(CODEBASE_MAP_AUTHORING_REF).toContain(
      'contracts.md#codebase-map-payload-schema-v2',
    );
  });

  it('ships a fixtures payload that passes its own schema', () => {
    expect(() => parseCodebaseMapPayload(validPayload)).not.toThrow();
  });
});

describe('parseCodebaseMapPayload', () => {
  it('accepts a payload with zero nodes and zero edges', () => {
    expect(() =>
      parseCodebaseMapPayload({
        title: 'Empty',
        nodes: [],
        edges: [],
        layout: { algorithm: 'elk-layered', options: {} },
      }),
    ).not.toThrow();
  });

  it('accepts every node kind and edge kind of the v1 enums', () => {
    expect(() =>
      parseCodebaseMapPayload({
        title: 'All kinds',
        nodes: (
          ['app', 'lib', 'tool', 'infra', 'e2e', 'external'] as const
        ).map((kind) => ({
          id: kind,
          label: kind,
          kind,
          group: 'g',
          description: '',
        })),
        edges: [
          { from: 'app', to: 'lib', kind: 'static' },
          { from: 'lib', to: 'tool', kind: 'implicit' },
        ],
        layout: {
          algorithm: 'elk-layered',
          options: { 'elk.direction': 'DOWN' },
        },
      }),
    ).not.toThrow();
  });

  it('accepts a node without a description', () => {
    expect(() =>
      parseCodebaseMapPayload({
        title: 'T',
        nodes: [{ id: 'a', label: 'a', kind: 'lib', group: 'g' }],
        edges: [],
        layout: { algorithm: 'elk-layered', options: {} },
      }),
    ).not.toThrow();
  });

  it('rejects an unknown node kind', () => {
    const payload = {
      ...validPayload,
      nodes: [
        { id: 'a', label: 'a', kind: 'service', group: '', description: '' },
      ],
    };
    expect(() => parseCodebaseMapPayload(payload)).toThrow(ArtifactError);
    expect(() => parseCodebaseMapPayload(payload)).toThrow(/nodes\/0\/kind/u);
  });

  it('rejects an unknown edge kind', () => {
    const payload = {
      ...validPayload,
      edges: [{ from: 'a', to: 'b', kind: 'dynamic' }],
    };
    expect(() => parseCodebaseMapPayload(payload)).toThrow(/edges\/0\/kind/u);
  });

  it('rejects an empty title', () => {
    expect(() =>
      parseCodebaseMapPayload({
        title: '',
        nodes: [],
        edges: [],
        layout: { algorithm: 'elk-layered', options: {} },
      }),
    ).toThrow(/title/u);
  });

  it('rejects an unknown layout algorithm', () => {
    expect(() =>
      parseCodebaseMapPayload({
        title: 'T',
        nodes: [],
        edges: [],
        layout: { algorithm: 'dot', options: {} },
      }),
    ).toThrow(/layout\/algorithm/u);
  });

  it('rejects unknown top-level fields', () => {
    const payload = { ...validPayload, extra: 1 };
    expect(() => parseCodebaseMapPayload(payload)).toThrow(
      /additional properties/u,
    );
  });

  it('rejects unknown node fields', () => {
    const payload = {
      ...validPayload,
      nodes: [
        {
          id: 'a',
          label: 'a',
          kind: 'lib',
          group: 'g',
          description: '',
          extra: 1,
        },
      ],
    };
    expect(() => parseCodebaseMapPayload(payload)).toThrow(
      /nodes\/0.*additional properties/u,
    );
  });
});

describe('parseCodebaseMapPayload v2 optional fields', () => {
  const v2Payload = {
    title: 'Subsystem map',
    nodes: [
      {
        id: 'api-gateway',
        label: 'api-gateway',
        kind: 'app',
        group: 'apps/services',
        description: 'Front door.',
        sublabel: 'Go HTTP',
        tag: 'owns authn',
      },
      {
        id: 'user-store',
        label: 'user-store',
        kind: 'infra',
        group: 'infras',
        description: 'Postgres.',
      },
      {
        id: 'devtools',
        label: 'devtools',
        kind: 'tool',
        group: 'tools/cli',
        description: 'CLI tools.',
      },
    ],
    edges: [
      {
        from: 'api-gateway',
        to: 'user-store',
        kind: 'static',
        label: 'sql over pgbouncer',
        variant: 'emphasis',
      },
    ],
    boundaries: [
      {
        id: 'platform-core',
        label: 'Platform core',
        wraps: ['api-gateway', 'user-store'],
      },
    ],
    layout: { algorithm: 'elk-layered', options: {} },
  };

  it('accepts boundaries, sublabel, tag, edge label and edge variant', () => {
    const payload = parseCodebaseMapPayload(v2Payload);
    expect(payload.boundaries).toEqual([
      {
        id: 'platform-core',
        label: 'Platform core',
        wraps: ['api-gateway', 'user-store'],
      },
    ]);
    expect(payload.nodes[0]?.sublabel).toBe('Go HTTP');
    expect(payload.nodes[0]?.tag).toBe('owns authn');
    expect(payload.edges[0]?.label).toBe('sql over pgbouncer');
    expect(payload.edges[0]?.variant).toBe('emphasis');
  });

  it('accepts empty boundaries and v1-shaped nodes and edges', () => {
    expect(() =>
      parseCodebaseMapPayload({ ...v2Payload, boundaries: [] }),
    ).not.toThrow();
  });

  it('rejects a boundary that wraps an unknown node and names the wrap path', () => {
    const payload = {
      ...v2Payload,
      boundaries: [
        {
          id: 'platform-core',
          label: 'Platform core',
          wraps: ['api-gateway', 'ghost'],
        },
      ],
    };
    expect(() => parseCodebaseMapPayload(payload)).toThrow(
      /boundaries\/0\/wraps\/1 wraps unknown node "ghost"/u,
    );
  });

  it('rejects a node wrapped by two boundaries', () => {
    const payload = {
      ...v2Payload,
      boundaries: [
        { id: 'one', label: 'One', wraps: ['api-gateway', 'devtools'] },
        { id: 'two', label: 'Two', wraps: ['api-gateway', 'user-store'] },
      ],
    };
    expect(() => parseCodebaseMapPayload(payload)).toThrow(
      /boundaries\/1\/wraps\/0 node "api-gateway" is already wrapped by boundary "one"/u,
    );
  });

  it('rejects a boundary with fewer than two members', () => {
    const payload = {
      ...v2Payload,
      boundaries: [{ id: 'one', label: 'One', wraps: ['api-gateway'] }],
    };
    expect(() => parseCodebaseMapPayload(payload)).toThrow(
      /boundaries\/0\/wraps.*fewer than 2/u,
    );
  });

  it('rejects a boundary id that is not kebab-case', () => {
    const payload = {
      ...v2Payload,
      boundaries: [
        {
          id: 'Platform Core',
          label: 'Platform core',
          wraps: ['api-gateway', 'user-store'],
        },
      ],
    };
    expect(() => parseCodebaseMapPayload(payload)).toThrow(
      /boundaries\/0\/id/u,
    );
  });

  it('rejects duplicate boundary ids', () => {
    const payload = {
      ...v2Payload,
      boundaries: [
        { id: 'one', label: 'One', wraps: ['api-gateway', 'user-store'] },
        { id: 'one', label: 'One again', wraps: ['devtools', 'api-gateway'] },
      ],
    };
    expect(() => parseCodebaseMapPayload(payload)).toThrow(
      /boundaries\/1\/id boundary id "one" is used by more than one boundary/u,
    );
  });

  it('rejects a boundary id that collides with a node id', () => {
    const payload = {
      ...v2Payload,
      boundaries: [
        {
          id: 'devtools',
          label: 'Devtools',
          wraps: ['api-gateway', 'user-store'],
        },
      ],
    };
    expect(() => parseCodebaseMapPayload(payload)).toThrow(
      /boundaries\/0\/id boundary id "devtools" collides with a node id/u,
    );
  });

  it('rejects a boundary label longer than 64 characters', () => {
    const payload = {
      ...v2Payload,
      boundaries: [
        {
          id: 'one',
          label: 'x'.repeat(65),
          wraps: ['api-gateway', 'user-store'],
        },
      ],
    };
    expect(() => parseCodebaseMapPayload(payload)).toThrow(
      /boundaries\/0\/label/u,
    );
  });

  it('rejects a node sublabel longer than 48 characters', () => {
    const payload = {
      ...v2Payload,
      nodes: [
        {
          ...v2Payload.nodes[0],
          sublabel: 'x'.repeat(49),
        },
        ...v2Payload.nodes.slice(1),
      ],
    };
    expect(() => parseCodebaseMapPayload(payload)).toThrow(
      /nodes\/0\/sublabel/u,
    );
  });

  it('rejects a node tag longer than 48 characters', () => {
    const payload = {
      ...v2Payload,
      nodes: [
        {
          ...v2Payload.nodes[0],
          tag: 'x'.repeat(49),
        },
        ...v2Payload.nodes.slice(1),
      ],
    };
    expect(() => parseCodebaseMapPayload(payload)).toThrow(/nodes\/0\/tag/u);
  });

  it('rejects an unknown edge variant', () => {
    const payload = {
      ...v2Payload,
      edges: [
        {
          from: 'api-gateway',
          to: 'user-store',
          kind: 'static',
          variant: 'dashed',
        },
      ],
    };
    expect(() => parseCodebaseMapPayload(payload)).toThrow(
      /edges\/0\/variant/u,
    );
  });

  it('rejects an edge label longer than 64 characters', () => {
    const payload = {
      ...v2Payload,
      edges: [
        {
          from: 'api-gateway',
          to: 'user-store',
          kind: 'static',
          label: 'x'.repeat(65),
        },
      ],
    };
    expect(() => parseCodebaseMapPayload(payload)).toThrow(/edges\/0\/label/u);
  });

  it('rejects unknown boundary fields', () => {
    const payload = {
      ...v2Payload,
      boundaries: [
        {
          id: 'one',
          label: 'One',
          wraps: ['api-gateway', 'user-store'],
          extra: 1,
        },
      ],
    };
    expect(() => parseCodebaseMapPayload(payload)).toThrow(
      /boundaries\/0.*additional properties/u,
    );
  });
});
