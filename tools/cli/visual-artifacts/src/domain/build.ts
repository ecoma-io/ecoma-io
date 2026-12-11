import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { artifactTitleOf, parseArtifactModel } from './artifact-model';
import { readSidecarFile } from './artifact-files';
import { collectFileEvidencePaths } from './evidence';
import {
  lookupArtifactType,
  lookupRenderer,
  lookupSourceAdapter,
  lookupValidator,
  rendererFormatIdsOf,
  validatePayload,
} from './registry';
import {
  buildSidecar,
  sha256Hex,
  sidecarPathFor,
  writeArtifactFiles,
} from './sidecar';
import type {
  AdapterContext,
  ArtifactTypeEntry,
  Finding,
  RenderContext,
  SourceRef,
} from './types';
import { ArtifactError } from './errors';
import { SOURCE_TYPE_DISALLOWED } from './codes';
import { embeddedMetadataOf } from './metadata';
import { GENERATOR_VERSION } from './versions';

async function runContentChecks(
  entry: ArtifactTypeEntry,
  payload: unknown,
  workspaceRoot: string,
  verifyUrls: boolean | undefined,
): Promise<Finding[]> {
  const findings: Finding[] = [];
  for (const check of entry.contentChecks ?? []) {
    findings.push(
      ...(await check.check(payload, { workspaceRoot, verifyUrls })),
    );
  }
  return findings;
}

export interface BuildOptions {
  readonly sourceRef: SourceRef;
  readonly outputPath: string;
  readonly formatId: string;
  readonly createdAtIso: string;
  readonly previousSidecarPath?: string;
  readonly verifyUrls?: boolean;
  readonly context: AdapterContext;
}

export interface BuildSummary {
  readonly written: boolean;
  readonly outputPath: string;
  readonly sidecarPath: string;
  readonly findings: readonly Finding[];
  readonly sourceFingerprints: Readonly<Record<string, string>>;
  readonly driftedSources: readonly string[];
}

export async function build(options: BuildOptions): Promise<BuildSummary> {
  const { sourceRef, outputPath, formatId, createdAtIso, context } = options;
  const adapter = lookupSourceAdapter(sourceRef.kind);
  const knownTypeIds = adapter.artifactTypeIds;
  if (knownTypeIds !== undefined) {
    const supportedTypeIds = knownTypeIds.filter((typeId) =>
      rendererFormatIdsOf(typeId).includes(formatId),
    );
    if (supportedTypeIds.length === 0) {
      const available = [
        ...new Set(
          knownTypeIds.flatMap((typeId) => rendererFormatIdsOf(typeId)),
        ),
      ].sort();
      throw new ArtifactError(
        `no renderer for artifact type ${knownTypeIds.join(' / ')} in format ${formatId}; available formats: ${available.join(', ')}`,
      );
    }
  }
  const adapterOutput = await adapter.load(sourceRef, context);
  const adapterFindings = adapterOutput.findings ?? [];
  const sourceFingerprints = {
    [adapterOutput.provenance.sourceType]: adapterOutput.fingerprint,
  };
  const previous = readSidecarFile(
    options.previousSidecarPath ?? sidecarPathFor(outputPath),
  );
  const driftedSources =
    previous.state === 'valid'
      ? Object.keys(sourceFingerprints)
          .filter(
            (sourceType) =>
              previous.sidecar.source_fingerprints[sourceType] !==
              sourceFingerprints[sourceType],
          )
          .sort()
      : [];
  if (adapterFindings.some((finding) => finding.severity === 'error')) {
    return {
      written: false,
      outputPath,
      sidecarPath: sidecarPathFor(outputPath),
      findings: adapterFindings,
      sourceFingerprints,
      driftedSources,
    };
  }
  const model = parseArtifactModel(adapterOutput.payload);
  const entry = lookupArtifactType(model.artifact_type);
  const requiredSourceTypes = entry.requiredSourceTypes;
  if (
    requiredSourceTypes !== undefined &&
    !requiredSourceTypes.includes(adapterOutput.provenance.sourceType)
  ) {
    return {
      written: false,
      outputPath,
      sidecarPath: sidecarPathFor(outputPath),
      findings: [
        ...adapterFindings,
        {
          code: SOURCE_TYPE_DISALLOWED,
          severity: 'error',
          path: 'artifact_type',
          message: `artifact type ${entry.typeId} requires a source adapter in: ${requiredSourceTypes.join(', ')} (got ${adapterOutput.provenance.sourceType})`,
        },
      ],
      sourceFingerprints,
      driftedSources,
    };
  }
  validatePayload(entry.typeId, model.payload);
  const contentFindings = await runContentChecks(
    entry,
    model.payload,
    context.workspaceRoot,
    options.verifyUrls,
  );
  if (contentFindings.some((finding) => finding.severity === 'error')) {
    return {
      written: false,
      outputPath,
      sidecarPath: sidecarPathFor(outputPath),
      findings: [...adapterFindings, ...contentFindings],
      sourceFingerprints,
      driftedSources,
    };
  }
  const renderer = lookupRenderer(entry.typeId, formatId);
  const validator = lookupValidator(formatId);
  const renderContext: RenderContext = {
    artifactType: entry.typeId,
    artifactTitle: artifactTitleOf(model.payload),
    schemaVersion: model.schema_version,
    payloadSchemaVersion: entry.payloadSchemaVersion,
    generatorVersion: GENERATOR_VERSION,
    workspaceRoot: context.workspaceRoot,
  };
  const rendered = await renderer.render(model.payload, renderContext);
  if (rendered.formatId !== formatId) {
    throw new ArtifactError(
      `renderer (${entry.typeId}, ${formatId}) produced output for format ${rendered.formatId}`,
    );
  }
  const expectedMetadata = embeddedMetadataOf(renderContext);
  const findings = [
    ...adapterFindings,
    ...contentFindings,
    ...validator.validate(rendered, expectedMetadata),
  ];
  if (findings.some((finding) => finding.severity === 'error')) {
    return {
      written: false,
      outputPath,
      sidecarPath: sidecarPathFor(outputPath),
      findings,
      sourceFingerprints,
      driftedSources,
    };
  }
  const evidenceFingerprints: Record<string, string> = {};
  for (const evidencePath of collectFileEvidencePaths(model.payload)) {
    try {
      evidenceFingerprints[evidencePath] = sha256Hex(
        readFileSync(join(context.workspaceRoot, evidencePath)),
      );
    } catch {
      /* Empty */
    }
  }
  const sidecar = buildSidecar({
    metadata: expectedMetadata,
    createdAtIso,
    outputPath,
    outputSha256: sha256Hex(rendered.bytes),
    sourceFingerprints,
    evidenceFingerprints,
    sources: [
      { source_type: adapterOutput.provenance.sourceType, ref: sourceRef },
    ],
    formatId,
    findingsSummary: {
      errors: 0,
      warnings: findings.filter((finding) => finding.severity === 'warning')
        .length,
    },
    patch: rendered.sidecarPatch,
  });
  writeArtifactFiles(outputPath, rendered.bytes, sidecar);
  return {
    written: true,
    outputPath,
    sidecarPath: sidecarPathFor(outputPath),
    findings,
    sourceFingerprints,
    driftedSources,
  };
}
