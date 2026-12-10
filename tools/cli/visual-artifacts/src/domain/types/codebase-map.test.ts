import { describe, expect, it } from 'vitest';

import {
  codebaseMapArtifactType,
  parseCodebaseMapPayload,
} from './codebase-map';

const validPayload = parseCodebaseMapPayload(
  codebaseMapArtifactType.fixtures[0],
);

describe('codebase-map artifact type registration data', () => {
  it('declares payload schema version 2', () => {
    expect(codebaseMapArtifactType.typeId).toBe('codebase-map');
    expect(codebaseMapArtifactType.payloadSchemaVersion).toBe(2);
  });

  it('ships a fixtures payload that passes its own schema', () => {
    expect(() => parseCodebaseMapPayload(validPayload)).not.toThrow();
  });
});
