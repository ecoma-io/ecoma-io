import { describe, expect, it } from 'vitest';

import { ArtifactError } from './errors';
import {
  GENERATOR_NAME,
  GENERATOR_VERSION,
  assertSupportedSchemaVersion,
} from './versions';

describe('assertSupportedSchemaVersion', () => {
  it('accepts the supported schema version', () => {
    expect(() => {
      assertSupportedSchemaVersion(1, 'source');
    }).not.toThrow();
  });

  it('rejects a newer schema version with an actionable message', () => {
    expect(() => {
      assertSupportedSchemaVersion(2, 'source');
    }).toThrow(ArtifactError);
    expect(() => {
      assertSupportedSchemaVersion(2, 'source');
    }).toThrow(/schema version 2 is not supported.*update the tool/u);
  });

  it('rejects versions below one', () => {
    expect(() => {
      assertSupportedSchemaVersion(0, 'sidecar');
    }).toThrow(ArtifactError);
  });
});

describe('generator identity constants', () => {
  it('declares the generator name and version', () => {
    expect(GENERATOR_NAME).toBe('visual-artifacts');
    expect(GENERATOR_VERSION).toBe('0.1.0');
  });
});
