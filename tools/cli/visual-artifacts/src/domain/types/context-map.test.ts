import { describe, expect, it } from 'vitest';

import { contextMapArtifactType, parseContextMapPayload } from './context-map';

const FIXTURE = parseContextMapPayload(contextMapArtifactType.fixtures[0]);

describe('context-map payload contract', () => {
  it('declares payload schema version 1', () => {
    expect(contextMapArtifactType.typeId).toBe('context-map');
    expect(contextMapArtifactType.payloadSchemaVersion).toBe(1);
  });

  it('accepts its own fixture payload', () => {
    expect(() => parseContextMapPayload(FIXTURE)).not.toThrow();
  });

  it('accepts a context without classification, owner or description', () => {
    expect(() =>
      parseContextMapPayload({
        title: 'Sparse map',
        contexts: [{ id: 'misc', name: 'Misc' }],
        relationships: [],
      }),
    ).not.toThrow();
  });

  it('rejects an unknown classification', () => {
    expect(() =>
      parseContextMapPayload({
        title: 'Bad map',
        contexts: [{ id: 'misc', name: 'Misc', classification: 'peripheral' }],
      }),
    ).toThrow(/does not match its schema/u);
  });

  it('rejects an unknown relationship pattern', () => {
    expect(() =>
      parseContextMapPayload({
        title: 'Bad map',
        contexts: [
          { id: 'a', name: 'A' },
          { id: 'b', name: 'B' },
        ],
        relationships: [{ from: 'a', to: 'b', pattern: 'big-ball-of-mud' }],
      }),
    ).toThrow(/does not match its schema/u);
  });
});

describe('context-map invariants', () => {
  it('rejects duplicate context ids', () => {
    expect(() =>
      parseContextMapPayload({
        ...FIXTURE,
        contexts: [
          ...FIXTURE.contexts,
          { id: 'identity', name: 'Identity clone' },
        ],
      }),
    ).toThrow(
      'contexts/4/id context id "identity" is used by more than one context',
    );
  });

  it('rejects a relationship whose source context is unknown', () => {
    expect(() =>
      parseContextMapPayload({
        ...FIXTURE,
        relationships: [
          { from: 'ghost', to: 'identity', pattern: 'partnership' },
        ],
      }),
    ).toThrow('relationships/0/from references unknown context "ghost"');
  });

  it('rejects a relationship whose target context is unknown', () => {
    expect(() =>
      parseContextMapPayload({
        ...FIXTURE,
        relationships: [
          { from: 'identity', to: 'ghost', pattern: 'partnership' },
        ],
      }),
    ).toThrow('relationships/0/to references unknown context "ghost"');
  });
});
