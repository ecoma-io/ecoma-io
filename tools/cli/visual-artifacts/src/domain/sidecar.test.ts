import { describe, expect, it } from 'vitest';

import { buildSidecar, sidecarPathFor } from './sidecar';
import type { EmbeddedMetadata } from './types';

const metadata: EmbeddedMetadata = {
  schema_version: 1,
  artifact_type: 'codebase-map',
  generator: 'visual-artifacts',
  generator_version: '0.1.0',
  payload_schema_version: 1,
};

describe('sidecarPathFor', () => {
  it('appends the .va.json suffix to the output path', () => {
    expect(sidecarPathFor('dist/codebase-map.html')).toBe(
      'dist/codebase-map.html.va.json',
    );
  });
});

describe('buildSidecar', () => {
  it('builds the sidecar from metadata plus volatile fields', () => {
    const sidecar = buildSidecar({
      metadata,
      createdAtIso: '2026-12-09T00:00:00.000Z',
      outputPath: 'dist/maps/codebase-map.html',
      sourceFingerprints: { inline: 'sha256:abc' },
      sources: [
        { source_type: 'inline', ref: { kind: 'inline', path: 'source.json' } },
      ],
      formatId: 'html',
      findingsSummary: { errors: 0, warnings: 2 },
      patch: {},
    });
    expect(sidecar).toEqual({
      schema_version: 1,
      artifact_type: 'codebase-map',
      generator: 'visual-artifacts',
      generator_version: '0.1.0',
      payload_schema_version: 1,
      created_at: '2026-12-09T00:00:00.000Z',
      output: 'codebase-map.html',
      source_fingerprints: { inline: 'sha256:abc' },
      sources: [
        {
          source_type: 'inline',
          ref: { kind: 'inline', path: 'source.json' },
        },
      ],
      formats: [
        {
          format_id: 'html',
          validated: true,
          findings_summary: { errors: 0, warnings: 2 },
        },
      ],
    });
  });

  it('lets the patch win on ordinary top-level keys', () => {
    const sidecar = buildSidecar({
      metadata,
      createdAtIso: '2026-12-09T00:00:00.000Z',
      outputPath: 'out.html',
      sourceFingerprints: {},
      sources: [],
      formatId: 'html',
      findingsSummary: { errors: 0, warnings: 0 },
      patch: { custom_note: 'kept' },
    });
    expect(sidecar).toMatchObject({ custom_note: 'kept' });
  });

  it('never lets the patch override created_at, source_fingerprints or sources', () => {
    const sidecar = buildSidecar({
      metadata,
      createdAtIso: '2026-12-09T00:00:00.000Z',
      outputPath: 'out.html',
      sourceFingerprints: { inline: 'sha256:keep' },
      sources: [{ source_type: 'inline', ref: { kind: 'inline', path: 'p' } }],
      formatId: 'html',
      findingsSummary: { errors: 0, warnings: 0 },
      patch: {
        created_at: '1999-01-01T00:00:00.000Z',
        source_fingerprints: { inline: 'sha256:evil' },
        sources: [],
      },
    });
    expect(sidecar.created_at).toBe('2026-12-09T00:00:00.000Z');
    expect(sidecar.source_fingerprints).toEqual({ inline: 'sha256:keep' });
    expect(sidecar.sources).toEqual([
      { source_type: 'inline', ref: { kind: 'inline', path: 'p' } },
    ]);
  });
});
