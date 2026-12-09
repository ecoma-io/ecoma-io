import { randomUUID } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

import { canonicalize } from './canonical';
import type { EmbeddedMetadata, SidecarMetadata, SourceRef } from './types';

export function sidecarPathFor(outputPath: string): string {
  return `${outputPath}.va.json`;
}

export interface SidecarInput {
  readonly metadata: EmbeddedMetadata;
  readonly createdAtIso: string;
  readonly outputPath: string;
  readonly sourceFingerprints: Record<string, string>;
  readonly sources: { source_type: string; ref: SourceRef }[];
  readonly formatId: string;
  readonly findingsSummary: { errors: number; warnings: number };
  readonly patch: Record<string, unknown>;
}

export function buildSidecar(input: SidecarInput): SidecarMetadata {
  const base: SidecarMetadata = {
    schema_version: input.metadata.schema_version,
    artifact_type: input.metadata.artifact_type,
    generator: input.metadata.generator,
    generator_version: input.metadata.generator_version,
    payload_schema_version: input.metadata.payload_schema_version,
    created_at: input.createdAtIso,
    output: basename(input.outputPath),
    source_fingerprints: input.sourceFingerprints,
    sources: input.sources,
    formats: [
      {
        format_id: input.formatId,
        validated: true,
        findings_summary: input.findingsSummary,
      },
    ],
  };
  const merged: SidecarMetadata = {
    ...base,
    ...input.patch,
    created_at: base.created_at,
    source_fingerprints: base.source_fingerprints,
    sources: base.sources,
  };
  return merged;
}

function writeAtomic(path: string, data: Uint8Array | string): void {
  mkdirSync(dirnameOf(path), { recursive: true });
  const tempPath = `${path}.tmp-${randomUUID()}`;
  try {
    writeFileSync(tempPath, data);
    renameSync(tempPath, path);
  } finally {
    rmSync(tempPath, { force: true });
  }
}

function dirnameOf(path: string): string {
  const index = path.lastIndexOf('/');
  if (index <= 0) {
    return '.';
  }
  return path.slice(0, index);
}

export function writeArtifactFiles(
  outputPath: string,
  bytes: Uint8Array,
  sidecar: SidecarMetadata,
): void {
  writeAtomic(outputPath, bytes);
  writeAtomic(sidecarPathFor(outputPath), canonicalize(sidecar));
}
