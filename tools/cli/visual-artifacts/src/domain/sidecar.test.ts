import { beforeEach, describe, expect, it, vi } from 'vitest';

const fsMock = vi.hoisted(() => ({
  calls: [] as string[],
  existingPaths: new Set<string>(),
  failRenameTarget: null as string | null,
  failWriteOrdinal: null as number | null,
  nextFd: 1,
  writeCount: 0,
}));

vi.mock('node:fs', () => ({
  closeSync: () => undefined,
  existsSync: (path: string) => fsMock.existingPaths.has(path),
  fsyncSync: () => undefined,
  mkdirSync: (path: string) => {
    fsMock.calls.push(`mkdir ${path}`);
  },
  openSync: () => fsMock.nextFd++,
  renameSync: (from: string, to: string) => {
    if (fsMock.failRenameTarget === to) {
      throw new Error(`injected rename failure for ${to}`);
    }
    fsMock.calls.push(`rename ${from} -> ${to}`);
    fsMock.existingPaths.add(to);
  },
  rmSync: (path: string) => {
    fsMock.calls.push(`rm ${path}`);
    fsMock.existingPaths.delete(path);
  },
  unlinkSync: (path: string) => {
    fsMock.calls.push(`unlink ${path}`);
    fsMock.existingPaths.delete(path);
  },
  writeFileSync: (path: string) => {
    fsMock.writeCount++;
    if (fsMock.failWriteOrdinal === fsMock.writeCount) {
      throw new Error(`injected write failure for ${path}`);
    }
    fsMock.calls.push(`write ${path}`);
    fsMock.existingPaths.add(path);
  },
}));

import {
  buildSidecar,
  sha256Hex,
  sidecarPathFor,
  sidecarSealOf,
  writeArtifactFiles,
  type SidecarInput,
} from './sidecar';
import type { EmbeddedMetadata } from './types';

const metadata: EmbeddedMetadata = {
  schema_version: 1,
  artifact_type: 'codebase-map',
  generator: 'visual-artifacts',
  generator_version: '0.1.0',
  payload_schema_version: 1,
};

const OUTPUT_SHA256 = 'a'.repeat(64);

function baseSidecarInput(): SidecarInput {
  return {
    metadata,
    createdAtIso: '2026-12-09T00:00:00.000Z',
    outputPath: 'dist/maps/codebase-map.html',
    outputSha256: OUTPUT_SHA256,
    sourceFingerprints: { inline: 'sha256:abc' },
    sources: [
      { source_type: 'inline', ref: { kind: 'inline', path: 'source.json' } },
    ],
    formatId: 'html',
    findingsSummary: { errors: 0, warnings: 2 },
    patch: {},
  };
}

describe('sidecarPathFor', () => {
  it('appends the .va.json suffix to the output path', () => {
    expect(sidecarPathFor('dist/codebase-map.html')).toBe(
      'dist/codebase-map.html.va.json',
    );
  });
});

describe('sha256Hex', () => {
  it('hashes bytes to lowercase hex', () => {
    expect(sha256Hex(new TextEncoder().encode('hello'))).toBe(
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
    );
  });
});

describe('buildSidecar', () => {
  it('builds the sidecar from metadata plus volatile fields', () => {
    const sidecar = buildSidecar(baseSidecarInput());
    expect(sidecar).toMatchObject({
      schema_version: 1,
      artifact_type: 'codebase-map',
      generator: 'visual-artifacts',
      generator_version: '0.1.0',
      payload_schema_version: 1,
      created_at: '2026-12-09T00:00:00.000Z',
      output: 'codebase-map.html',
      output_sha256: OUTPUT_SHA256,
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
    expect(sidecar.sidecar_seal).toMatch(/^[0-9a-f]{64}$/u);
    expect(sidecar.sidecar_seal).toBe(sidecarSealOf(sidecar));
  });

  it('lets the patch win on ordinary top-level keys', () => {
    const sidecar = buildSidecar({
      ...baseSidecarInput(),
      outputPath: 'out.html',
      sourceFingerprints: {},
      sources: [],
      findingsSummary: { errors: 0, warnings: 0 },
      patch: { custom_note: 'kept' },
    });
    expect(sidecar).toMatchObject({ custom_note: 'kept' });
  });

  it('records evidence fingerprints and binds them into the seal', () => {
    const withEvidence = buildSidecar({
      ...baseSidecarInput(),
      evidenceFingerprints: { 'src/domain/sidecar.ts': 'c'.repeat(64) },
    });
    expect(withEvidence.evidence_fingerprints).toEqual({
      'src/domain/sidecar.ts': 'c'.repeat(64),
    });
    const withoutEvidence = buildSidecar(baseSidecarInput());
    expect('evidence_fingerprints' in withoutEvidence).toBe(false);
    expect(withEvidence.sidecar_seal).not.toBe(withoutEvidence.sidecar_seal);
    expect(withEvidence.sidecar_seal).toBe(sidecarSealOf(withEvidence));
  });

  it('rejects a patch that overrides a domain-owned static field', () => {
    for (const field of [
      'schema_version',
      'artifact_type',
      'generator',
      'generator_version',
      'payload_schema_version',
      'created_at',
      'source_fingerprints',
      'sources',
      'output',
      'output_sha256',
      'sidecar_seal',
      'evidence_fingerprints',
      'formats',
    ]) {
      expect(() =>
        buildSidecar({
          ...baseSidecarInput(),
          outputPath: 'out.html',
          patch: { [field]: 'evil' },
        }),
      ).toThrow(
        new RegExp(
          `sidecar patch must not override the domain-owned field ${field}`,
        ),
      );
    }
  });

  it('rejects a merged sidecar that does not match the sidecar schema', () => {
    expect(() =>
      buildSidecar({
        ...baseSidecarInput(),
        patch: { render: { engine: 'hyperframes' } },
      }),
    ).toThrow(
      /merged sidecar does not match the visual artifacts sidecar schema/u,
    );
  });
});

describe('sidecarSealOf', () => {
  it('binds every metadata field, so any edit changes the seal', () => {
    const sidecar = buildSidecar(baseSidecarInput());
    for (const field of [
      'created_at',
      'output',
      'output_sha256',
      'generator_version',
    ] as const) {
      const tampered = { ...sidecar, [field]: 'tampered-value' };
      expect(sidecarSealOf(tampered)).not.toBe(sidecar.sidecar_seal);
    }
  });

  it('ignores the seal field itself, so the recorded seal verifies', () => {
    const sidecar = buildSidecar(baseSidecarInput());
    expect(
      sidecarSealOf({ ...sidecar, sidecar_seal: 'wrong'.padEnd(64, '0') }),
    ).toBe(sidecar.sidecar_seal);
  });
});

describe('writeArtifactFiles', () => {
  const outputPath = 'dist/maps/codebase-map.html';
  const sidecarPath = sidecarPathFor(outputPath);
  const bytes = new TextEncoder().encode('<html></html>');
  const sidecar = buildSidecar(baseSidecarInput());

  beforeEach(() => {
    fsMock.calls = [];
    fsMock.existingPaths = new Set();
    fsMock.failRenameTarget = null;
    fsMock.failWriteOrdinal = null;
    fsMock.writeCount = 0;
  });

  function stagedTempPaths(): string[] {
    return fsMock.calls
      .filter((call) => call.startsWith('write '))
      .map((call) => call.slice('write '.length))
      .filter((path) => path.includes('/.tmp-'));
  }

  it('stages both files, removes the stale sidecar, then publishes output before sidecar', () => {
    fsMock.existingPaths.add(sidecarPath);
    writeArtifactFiles(outputPath, bytes, sidecar);
    expect(stagedTempPaths()).toHaveLength(2);
    const unlinkIndex = fsMock.calls.indexOf(`unlink ${sidecarPath}`);
    const outputRenameIndex = fsMock.calls.indexOf(
      `rename ${stagedTempPaths()[0]} -> ${outputPath}`,
    );
    const sidecarRenameIndex = fsMock.calls.indexOf(
      `rename ${stagedTempPaths()[1]} -> ${sidecarPath}`,
    );
    expect(unlinkIndex).toBeGreaterThan(-1);
    expect(outputRenameIndex).toBeGreaterThan(unlinkIndex);
    expect(sidecarRenameIndex).toBe(fsMock.calls.length - 1);
    expect(sidecarRenameIndex).toBeGreaterThan(outputRenameIndex);
    expect(fsMock.calls.filter((call) => call.startsWith('rm '))).toEqual([]);
  });

  it('removes a stale sidecar and publishes without rollback when nothing fails', () => {
    writeArtifactFiles(outputPath, bytes, sidecar);
    expect(fsMock.calls.some((call) => call.startsWith('unlink '))).toBe(false);
    expect(fsMock.calls.filter((call) => call.startsWith('rm '))).toEqual([]);
  });

  it('rolls back the published output and removes the temp files when the sidecar rename fails', () => {
    fsMock.failRenameTarget = sidecarPath;
    expect(() => {
      writeArtifactFiles(outputPath, bytes, sidecar);
    }).toThrow(/cannot publish sidecar file/u);
    expect(fsMock.calls).toContain(`rm ${outputPath}`);
    for (const tempPath of stagedTempPaths()) {
      expect(fsMock.calls).toContain(`rm ${tempPath}`);
    }
    expect(
      fsMock.calls.some((call) => call.includes(`-> ${sidecarPath}`)),
    ).toBe(false);
  });

  it('keeps the previous pair and removes only the temp files when the output rename fails', () => {
    fsMock.failRenameTarget = outputPath;
    expect(() => {
      writeArtifactFiles(outputPath, bytes, sidecar);
    }).toThrow(/cannot publish output file/u);
    expect(fsMock.calls).not.toContain(`rm ${outputPath}`);
    for (const tempPath of stagedTempPaths()) {
      expect(fsMock.calls).toContain(`rm ${tempPath}`);
    }
  });

  it('wraps a staging failure into an ArtifactError and removes the temp files', () => {
    fsMock.failWriteOrdinal = 2;
    expect(() => {
      writeArtifactFiles(outputPath, bytes, sidecar);
    }).toThrow(/cannot write sidecar file/u);
    const written = stagedTempPaths();
    expect(written).toHaveLength(1);
    expect(fsMock.calls).toContain(`rm ${written[0]}`);
  });
});
