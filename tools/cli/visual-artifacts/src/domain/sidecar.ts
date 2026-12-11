import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';

import { canonicalize } from './canonical';
import { ArtifactError } from './errors';
import { parseSidecarMetadata } from './schemas';
import type { EmbeddedMetadata, SidecarMetadata, SourceRef } from './types';

const PROTECTED_SIDECAR_FIELDS: readonly string[] = [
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
];

export function sidecarPathFor(outputPath: string): string {
  return `${outputPath}.va.json`;
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export interface SidecarInput {
  readonly metadata: EmbeddedMetadata;
  readonly createdAtIso: string;
  readonly outputPath: string;
  readonly outputSha256: string;
  readonly sourceFingerprints: Record<string, string>;
  readonly evidenceFingerprints?: Record<string, string>;
  readonly sources: { source_type: string; ref: SourceRef }[];
  readonly formatId: string;
  readonly findingsSummary: { errors: number; warnings: number };
  readonly patch: Record<string, unknown>;
}

export function buildSidecar(input: SidecarInput): SidecarMetadata {
  for (const field of PROTECTED_SIDECAR_FIELDS) {
    if (field in input.patch) {
      throw new ArtifactError(
        `sidecar patch must not override the domain-owned field ${field}`,
      );
    }
  }
  const sidecar: SidecarMetadata = {
    schema_version: input.metadata.schema_version,
    artifact_type: input.metadata.artifact_type,
    generator: input.metadata.generator,
    generator_version: input.metadata.generator_version,
    payload_schema_version: input.metadata.payload_schema_version,
    created_at: input.createdAtIso,
    output: basename(input.outputPath),
    output_sha256: input.outputSha256,
    source_fingerprints: input.sourceFingerprints,
    ...(input.evidenceFingerprints !== undefined &&
    Object.keys(input.evidenceFingerprints).length > 0
      ? { evidence_fingerprints: input.evidenceFingerprints }
      : {}),
    sources: input.sources,
    formats: [
      {
        format_id: input.formatId,
        validated: true,
        findings_summary: input.findingsSummary,
      },
    ],
    ...input.patch,
  };
  const sealed = { ...sidecar, sidecar_seal: sidecarSealOf(sidecar) };
  if (parseSidecarMetadata(sealed) === undefined) {
    throw new ArtifactError(
      'merged sidecar does not match the visual artifacts sidecar schema',
    );
  }
  return sealed;
}

export function sidecarSealOf(sidecar: SidecarMetadata): string {
  const unsealed = { ...sidecar };
  delete unsealed.sidecar_seal;
  return sha256Hex(Buffer.from(canonicalize(unsealed), 'utf8'));
}

function tempPathIn(dir: string): string {
  return join(dir, `.tmp-${randomUUID()}`);
}

function writeFsynced(path: string, data: Uint8Array | string): void {
  writeFileSync(path, data);
  const fd = openSync(path, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function fsyncDirBestEffort(dir: string): void {
  try {
    const fd = openSync(dir, 'r');
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {
    /* Empty */
  }
}

function discard(path: string): void {
  try {
    rmSync(path, { force: true });
  } catch {
    /* Empty */
  }
}

function publicationError(
  action: string,
  path: string,
  error: unknown,
): ArtifactError {
  const reason = error instanceof Error ? error.message : String(error);
  return new ArtifactError(`cannot ${action} ${path}: ${reason}`, {
    cause: error,
  });
}

export function writeArtifactFiles(
  outputPath: string,
  bytes: Uint8Array,
  sidecar: SidecarMetadata,
): void {
  const sidecarPath = sidecarPathFor(outputPath);
  const dir = dirnameOf(outputPath);
  const outputTemp = tempPathIn(dir);
  const sidecarTemp = tempPathIn(dir);
  let outputPublished = false;
  try {
    try {
      mkdirSync(dir, { recursive: true });
    } catch (error) {
      throw publicationError('create output directory', dir, error);
    }
    try {
      writeFsynced(outputTemp, bytes);
    } catch (error) {
      throw publicationError('write output file', outputTemp, error);
    }
    try {
      writeFsynced(sidecarTemp, canonicalize(sidecar));
    } catch (error) {
      throw publicationError('write sidecar file', sidecarTemp, error);
    }
    try {
      if (existsSync(sidecarPath)) {
        unlinkSync(sidecarPath);
      }
    } catch (error) {
      throw publicationError('remove stale sidecar file', sidecarPath, error);
    }
    try {
      renameSync(outputTemp, outputPath);
    } catch (error) {
      throw publicationError('publish output file', outputPath, error);
    }
    outputPublished = true;
    try {
      renameSync(sidecarTemp, sidecarPath);
    } catch (error) {
      throw publicationError('publish sidecar file', sidecarPath, error);
    }
  } catch (error) {
    if (outputPublished) {
      discard(outputPath);
    }
    discard(outputTemp);
    discard(sidecarTemp);
    throw error;
  }
  fsyncDirBestEffort(dir);
}

function dirnameOf(path: string): string {
  const index = path.lastIndexOf('/');
  if (index <= 0) {
    return '.';
  }
  return path.slice(0, index);
}
