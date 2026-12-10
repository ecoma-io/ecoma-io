import { describe, expect, it } from 'vitest';

import {
  architectureMapArtifactType,
  parseArchitectureMapPayload,
  type ArchitectureMapPayload,
} from './architecture-map';

const FIXTURE = parseArchitectureMapPayload(
  architectureMapArtifactType.fixtures[0],
);

function payloadWith(
  overrides: Partial<ArchitectureMapPayload>,
): ArchitectureMapPayload {
  return { ...FIXTURE, ...overrides };
}

function withElement(
  index: number,
  overrides: Partial<ArchitectureMapPayload['elements'][number]>,
): ArchitectureMapPayload {
  return payloadWith({
    elements: FIXTURE.elements.map((element, position) =>
      position === index ? { ...element, ...overrides } : element,
    ),
  });
}

describe('architecture-map payload contract', () => {
  it('declares payload schema version 1', () => {
    expect(architectureMapArtifactType.typeId).toBe('architecture-map');
    expect(architectureMapArtifactType.payloadSchemaVersion).toBe(1);
  });

  it('accepts its own fixture payload', () => {
    expect(() => parseArchitectureMapPayload(FIXTURE)).not.toThrow();
  });

  it('rejects a payload that does not match the schema', () => {
    expect(() =>
      parseArchitectureMapPayload({
        ...FIXTURE,
        elements: [{ id: 'x', name: 'X', kind: 'database' }],
      }),
    ).toThrow(/does not match its schema/u);
  });

  it('rejects an unknown relationship interaction', () => {
    expect(() =>
      parseArchitectureMapPayload(
        payloadWith({
          relationships: [
            {
              from: 'consumer',
              to: 'console-site',
              interaction: 'eventual' as never,
            },
          ],
        }),
      ),
    ).toThrow(/does not match its schema/u);
  });
});

describe('architecture-map element ownership invariants', () => {
  it('rejects duplicate element ids', () => {
    expect(() =>
      parseArchitectureMapPayload(
        payloadWith({
          elements: [
            ...FIXTURE.elements,
            { id: 'consumer', name: 'Duplicate', kind: 'person' },
          ],
        }),
      ),
    ).toThrow(
      'elements/5/id element id "consumer" is used by more than one element',
    );
  });

  it('requires a container to declare a parent', () => {
    expect(() =>
      parseArchitectureMapPayload(withElement(2, { parent: undefined })),
    ).toThrow('elements/2/parent a container must declare a parent');
  });

  it('rejects a parent on a person', () => {
    expect(() =>
      parseArchitectureMapPayload(withElement(0, { parent: 'ecoma-platform' })),
    ).toThrow('elements/0/parent a person must not declare a parent');
  });

  it('requires a component parent to be a container', () => {
    expect(() =>
      parseArchitectureMapPayload(withElement(4, { parent: 'ecoma-platform' })),
    ).toThrow('elements/4/parent a component must be owned by a container');
  });

  it('rejects a parent that is not declared', () => {
    expect(() =>
      parseArchitectureMapPayload(withElement(4, { parent: 'ghost' })),
    ).toThrow('elements/4/parent references unknown element "ghost"');
  });
});

describe('architecture-map relationship invariants', () => {
  it('rejects an unknown relationship endpoint', () => {
    expect(() =>
      parseArchitectureMapPayload(
        payloadWith({
          relationships: [
            { from: 'consumer', to: 'ghost', interaction: 'sync' },
          ],
        }),
      ),
    ).toThrow('relationships/0/to references unknown element "ghost"');
  });

  it('rejects a relationship between an element and itself', () => {
    expect(() =>
      parseArchitectureMapPayload(
        payloadWith({
          relationships: [
            { from: 'consumer', to: 'consumer', interaction: 'sync' },
          ],
        }),
      ),
    ).toThrow('relationships/0 must connect two different elements');
  });
});

describe('architecture-map deployment invariants', () => {
  it('rejects an instance of an unknown container', () => {
    expect(() =>
      parseArchitectureMapPayload(
        payloadWith({
          deployment: {
            nodes: [
              {
                id: 'staging-cluster',
                name: 'Staging VPS',
                environment: 'staging',
                instances: [{ id: 'id-staging', containerId: 'ghost' }],
              },
            ],
          },
        }),
      ),
    ).toThrow(
      'deployment/nodes/0/instances/0/containerId references unknown element "ghost"',
    );
  });

  it('rejects an instance of an element that is not a container', () => {
    expect(() =>
      parseArchitectureMapPayload(
        payloadWith({
          deployment: {
            nodes: [
              {
                id: 'staging-cluster',
                name: 'Staging VPS',
                environment: 'staging',
                instances: [
                  { id: 'consumer-instance', containerId: 'consumer' },
                ],
              },
            ],
          },
        }),
      ),
    ).toThrow(
      'deployment/nodes/0/instances/0/containerId "consumer" is not a container',
    );
  });

  it('rejects duplicate instance ids within a deployment node', () => {
    expect(() =>
      parseArchitectureMapPayload(
        payloadWith({
          deployment: {
            nodes: [
              {
                id: 'staging-cluster',
                name: 'Staging VPS',
                environment: 'staging',
                instances: [
                  { id: 'shared', containerId: 'id-service' },
                  { id: 'shared', containerId: 'console-site' },
                ],
              },
            ],
          },
        }),
      ),
    ).toThrow(
      'deployment/nodes/0/instances/1/id instance id "shared" is used more than once',
    );
  });
});

describe('architecture-map view invariants', () => {
  it('rejects an element restriction on a non-filtered view', () => {
    expect(() =>
      parseArchitectureMapPayload(
        payloadWith({
          views: [
            {
              id: 'landscape',
              title: 'Landscape',
              kind: 'landscape',
              includes: ['consumer'],
            },
          ],
        }),
      ),
    ).toThrow(
      'views/0/includes only filtered views may restrict the element set',
    );
  });

  it('requires a filtered view to include at least one element', () => {
    expect(() =>
      parseArchitectureMapPayload(
        payloadWith({
          views: [{ id: 'scope', title: 'Scope', kind: 'filtered' }],
        }),
      ),
    ).toThrow(
      'views/0/includes a filtered view must include at least one element',
    );
  });
});
