import { describe, expect, it } from 'vitest';

import {
  flowMapArtifactType,
  parseFlowMapPayload,
  type FlowMapPayload,
} from './flow-map';

const FIXTURE = parseFlowMapPayload(flowMapArtifactType.fixtures[0]);

function payloadWith(overrides: Partial<FlowMapPayload>): FlowMapPayload {
  return { ...FIXTURE, ...overrides };
}

describe('flow-map payload contract', () => {
  it('declares payload schema version 1', () => {
    expect(flowMapArtifactType.typeId).toBe('flow-map');
    expect(flowMapArtifactType.payloadSchemaVersion).toBe(1);
  });

  it('accepts its own fixture payload', () => {
    expect(() => parseFlowMapPayload(FIXTURE)).not.toThrow();
  });

  it('accepts a step without transfer and note', () => {
    expect(() =>
      parseFlowMapPayload(
        payloadWith({
          steps: [
            {
              from: 'author',
              to: 'cli',
              label: 'submits source',
              kind: 'sync',
            },
          ],
        }),
      ),
    ).not.toThrow();
  });

  it('rejects an unknown subject', () => {
    expect(() =>
      parseFlowMapPayload({ ...FIXTURE, subject: 'events' as never }),
    ).toThrow(/does not match its schema/u);
  });

  it('rejects an unknown step kind', () => {
    expect(() =>
      parseFlowMapPayload(
        payloadWith({
          steps: [
            {
              from: 'author',
              to: 'cli',
              label: 'submits source',
              kind: 'fire-and-forget' as never,
            },
          ],
        }),
      ),
    ).toThrow(/does not match its schema/u);
  });
});

describe('flow-map invariants', () => {
  it('rejects duplicate participant ids', () => {
    expect(() =>
      parseFlowMapPayload(
        payloadWith({
          participants: [
            ...FIXTURE.participants,
            { id: 'cli', name: 'Second CLI', kind: 'service' },
          ],
        }),
      ),
    ).toThrow(
      'participants/4/id participant id "cli" is used by more than one participant',
    );
  });

  it('rejects a step whose target participant is unknown', () => {
    expect(() =>
      parseFlowMapPayload(
        payloadWith({
          steps: [
            {
              from: 'author',
              to: 'ghost',
              label: 'submits source',
              kind: 'sync',
            },
          ],
        }),
      ),
    ).toThrow('steps/0/to references unknown participant "ghost"');
  });

  it('rejects a step whose source participant is unknown', () => {
    expect(() =>
      parseFlowMapPayload(
        payloadWith({
          steps: [
            { from: 'ghost', to: 'cli', label: 'submits source', kind: 'sync' },
          ],
        }),
      ),
    ).toThrow('steps/0/from references unknown participant "ghost"');
  });
});
