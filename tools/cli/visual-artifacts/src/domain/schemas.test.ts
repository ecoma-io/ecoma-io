import { describe, expect, it } from 'vitest';

import type { ErrorObject } from 'ajv';

import type { EmbeddedMetadata, SidecarMetadata } from './types';
import {
  EMBEDDED_METADATA_SCHEMA,
  formatAjvErrors,
  parseEmbeddedMetadata,
  parseSidecarMetadata,
} from './schemas';

const embeddedMetadata: EmbeddedMetadata = {
  schema_version: 1,
  artifact_type: 'codebase-map',
  generator: 'visual-artifacts',
  generator_version: '0.1.0',
  payload_schema_version: 1,
};

const sidecarMetadata: SidecarMetadata = {
  ...embeddedMetadata,
  created_at: '2026-12-09T00:00:00.000Z',
  output: 'codebase-map.html',
  output_sha256: 'a'.repeat(64),
  source_fingerprints: { 'nx-graph': 'sha256:abc' },
  sources: [{ source_type: 'nx-graph', ref: {} }],
  formats: [
    {
      format_id: 'html',
      validated: true,
      findings_summary: { errors: 0, warnings: 0 },
    },
  ],
};

describe('EMBEDDED_METADATA_SCHEMA', () => {
  it('is a draft 2020-12 schema', () => {
    expect(EMBEDDED_METADATA_SCHEMA.$schema).toBe(
      'https://json-schema.org/draft/2020-12/schema',
    );
  });
});

describe('parseEmbeddedMetadata', () => {
  it('accepts the five embedded fields', () => {
    expect(parseEmbeddedMetadata(embeddedMetadata)).toEqual(embeddedMetadata);
  });

  it('rejects a missing field', () => {
    const { generator_version: _omitted, ...withoutGeneratorVersion } =
      embeddedMetadata;
    expect(parseEmbeddedMetadata(withoutGeneratorVersion)).toBeUndefined();
  });

  it('rejects unknown fields', () => {
    expect(
      parseEmbeddedMetadata({ ...embeddedMetadata, created_at: 'x' }),
    ).toBeUndefined();
  });

  it('rejects wrong field types', () => {
    expect(
      parseEmbeddedMetadata({ ...embeddedMetadata, schema_version: '1' }),
    ).toBeUndefined();
    expect(
      parseEmbeddedMetadata({ ...embeddedMetadata, schema_version: 1.5 }),
    ).toBeUndefined();
    expect(
      parseEmbeddedMetadata({ ...embeddedMetadata, schema_version: 0 }),
    ).toBeUndefined();
  });

  it('rejects non-objects and non-JSON values', () => {
    expect(parseEmbeddedMetadata('x')).toBeUndefined();
    expect(parseEmbeddedMetadata(null)).toBeUndefined();
    expect(parseEmbeddedMetadata(undefined)).toBeUndefined();
  });
});

describe('parseSidecarMetadata', () => {
  it('accepts embedded fields plus volatile fields', () => {
    expect(parseSidecarMetadata(sidecarMetadata)).toEqual(sidecarMetadata);
  });

  it('rejects an empty formats array', () => {
    expect(
      parseSidecarMetadata({ ...sidecarMetadata, formats: [] }),
    ).toBeUndefined();
  });

  it('rejects a missing created_at or output field', () => {
    const { created_at: _createdAt, ...withoutCreatedAt } = sidecarMetadata;
    const { output: _output, ...withoutOutput } = sidecarMetadata;
    expect(parseSidecarMetadata(withoutCreatedAt)).toBeUndefined();
    expect(parseSidecarMetadata(withoutOutput)).toBeUndefined();
  });

  it('rejects a format entry with an unknown field', () => {
    expect(
      parseSidecarMetadata({
        ...sidecarMetadata,
        formats: [
          {
            format_id: 'html',
            validated: true,
            extra: 1,
            findings_summary: { errors: 0, warnings: 0 },
          },
        ],
      }),
    ).toBeUndefined();
  });

  it('rejects a source entry without its ref', () => {
    expect(
      parseSidecarMetadata({
        ...sidecarMetadata,
        sources: [{ source_type: 'nx-graph' }],
      }),
    ).toBeUndefined();
  });

  it('accepts a legacy sidecar without output_sha256', () => {
    const legacySidecar: Omit<SidecarMetadata, 'output_sha256'> = {
      ...embeddedMetadata,
      created_at: '2026-12-09T00:00:00.000Z',
      output: 'codebase-map.html',
      source_fingerprints: { 'nx-graph': 'sha256:abc' },
      sources: [{ source_type: 'nx-graph', ref: {} }],
      formats: [
        {
          format_id: 'html',
          validated: true,
          findings_summary: { errors: 0, warnings: 0 },
        },
      ],
    };
    expect(parseSidecarMetadata(legacySidecar)).toEqual(legacySidecar);
  });

  it('rejects a malformed output_sha256 when present', () => {
    for (const hash of ['a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), '']) {
      expect(
        parseSidecarMetadata({ ...sidecarMetadata, output_sha256: hash }),
      ).toBeUndefined();
    }
  });

  it('accepts a 64-hex sidecar_seal alongside the required fields', () => {
    expect(
      parseSidecarMetadata({
        ...sidecarMetadata,
        sidecar_seal: 'b'.repeat(64),
      }),
    ).toEqual({ ...sidecarMetadata, sidecar_seal: 'b'.repeat(64) });
  });

  it('rejects a malformed sidecar_seal when present', () => {
    for (const seal of ['b'.repeat(63), 'b'.repeat(65), 'B'.repeat(64)]) {
      expect(
        parseSidecarMetadata({ ...sidecarMetadata, sidecar_seal: seal }),
      ).toBeUndefined();
    }
  });

  it('accepts 64-hex evidence fingerprints keyed by workspace path', () => {
    expect(
      parseSidecarMetadata({
        ...sidecarMetadata,
        evidence_fingerprints: { 'src/domain/sidecar.ts': 'c'.repeat(64) },
      }),
    ).toEqual({
      ...sidecarMetadata,
      evidence_fingerprints: { 'src/domain/sidecar.ts': 'c'.repeat(64) },
    });
  });

  it('rejects a malformed evidence fingerprint digest when present', () => {
    for (const digest of ['c'.repeat(63), 'c'.repeat(65), 'C'.repeat(64)]) {
      expect(
        parseSidecarMetadata({
          ...sidecarMetadata,
          evidence_fingerprints: { 'src/domain/sidecar.ts': digest },
        }),
      ).toBeUndefined();
    }
  });
});

describe('SIDECAR_SCHEMA', () => {
  it('rejects a sidecar without any format entry through the compiled validator', () => {
    expect(
      parseSidecarMetadata({ ...sidecarMetadata, formats: [] }),
    ).toBeUndefined();
  });
});

describe('formatAjvErrors', () => {
  it('joins instance path and message per error', () => {
    const errors: ErrorObject[] = [
      {
        instancePath: '/formats',
        message: 'must have required property',
        keyword: 'required',
        schemaPath: '#/properties/formats',
        params: {},
        schema: true,
        parentSchema: {},
      },
    ];
    expect(formatAjvErrors(errors)).toBe(
      '/formats must have required property',
    );
  });

  it('uses the root marker for errors without an instance path', () => {
    const errors: ErrorObject[] = [
      {
        instancePath: '',
        message: 'must be object',
        keyword: 'type',
        schemaPath: '#/type',
        params: {},
        schema: true,
        parentSchema: {},
      },
    ];
    expect(formatAjvErrors(errors)).toBe('(root) must be object');
  });

  it('returns an empty text for absent errors', () => {
    expect(formatAjvErrors(null)).toBe('');
  });
});
