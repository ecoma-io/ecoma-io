import { describe, expect, it } from 'vitest';

import {
  domainModelArtifactType,
  parseDomainModelPayload,
  type DomainModelPayload,
} from './domain-model';

const FIXTURE = parseDomainModelPayload(domainModelArtifactType.fixtures[0]);

function payloadWith(
  overrides: Partial<DomainModelPayload>,
): DomainModelPayload {
  return { ...FIXTURE, ...overrides };
}

function withElement(
  index: number,
  overrides: Partial<DomainModelPayload['elements'][number]>,
): DomainModelPayload {
  return payloadWith({
    elements: FIXTURE.elements.map((element, position) =>
      position === index ? { ...element, ...overrides } : element,
    ),
  });
}

describe('domain-model payload contract', () => {
  it('declares payload schema version 1', () => {
    expect(domainModelArtifactType.typeId).toBe('domain-model');
    expect(domainModelArtifactType.payloadSchemaVersion).toBe(1);
  });

  it('accepts its own fixture payload', () => {
    expect(() => parseDomainModelPayload(FIXTURE)).not.toThrow();
  });

  it('rejects an unknown element kind', () => {
    expect(() =>
      parseDomainModelPayload(withElement(3, { kind: 'repository' as never })),
    ).toThrow(/does not match its schema/u);
  });

  it('rejects an unknown relationship kind', () => {
    expect(() =>
      parseDomainModelPayload(
        payloadWith({
          relationships: [
            { from: 'session', to: 'credential', kind: 'depends-on' as never },
          ],
        }),
      ),
    ).toThrow(/does not match its schema/u);
  });
});

describe('domain-model aggregate invariants', () => {
  it('rejects duplicate element ids', () => {
    expect(() =>
      parseDomainModelPayload(
        payloadWith({
          elements: [
            ...FIXTURE.elements,
            { id: 'credential', name: 'Credential clone', kind: 'entity' },
          ],
        }),
      ),
    ).toThrow(
      'elements/6/id element id "credential" is used by more than one element',
    );
  });

  it('rejects an aggregate that declares a membership in another aggregate', () => {
    expect(() =>
      parseDomainModelPayload(
        payloadWith({
          elements: [
            ...FIXTURE.elements,
            {
              id: 'nested',
              name: 'Nested',
              kind: 'aggregate',
              aggregate: 'session',
            },
          ],
        }),
      ),
    ).toThrow(
      'elements/6/aggregate an aggregate element cannot belong to another aggregate',
    );
  });

  it('rejects membership in an aggregate that is not declared', () => {
    expect(() =>
      parseDomainModelPayload(withElement(1, { aggregate: 'ghost' })),
    ).toThrow('elements/1/aggregate references unknown aggregate "ghost"');
  });

  it('rejects membership in an element that is not an aggregate', () => {
    expect(() =>
      parseDomainModelPayload(withElement(1, { aggregate: 'credential' })),
    ).toThrow('elements/1/aggregate "credential" is not an aggregate element');
  });
});

describe('domain-model relationship invariants', () => {
  it('rejects an unknown relationship target', () => {
    expect(() =>
      parseDomainModelPayload(
        payloadWith({
          relationships: [{ from: 'session', to: 'ghost', kind: 'references' }],
        }),
      ),
    ).toThrow('relationships/0/to references unknown element "ghost"');
  });
});
