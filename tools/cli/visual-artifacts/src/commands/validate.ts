import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { defineCommand } from 'citty';

import {
  SIDECAR_ARTIFACT_TYPE_UNKNOWN,
  SIDECAR_HASH_MISMATCH,
  SIDECAR_INVALID,
  SIDECAR_METADATA_MISMATCH,
  SIDECAR_MISSING,
  SIDECAR_SEAL_MISMATCH,
  SIDECAR_UNSEALED,
  SOURCE_TYPE_DISALLOWED,
} from '../domain/codes';
import {
  readEmbeddedMetadata,
  readSidecarFile,
  requireReadableFile,
} from '../domain/artifact-files';
import { checkEvidenceFreshness } from '../domain/evidence-freshness';
import {
  listValidatorFormatIds,
  lookupValidator,
  lookupArtifactType,
} from '../domain/registry';
import { sha256Hex, sidecarPathFor, sidecarSealOf } from '../domain/sidecar';
import type {
  EmbeddedMetadata,
  Finding,
  SidecarMetadata,
} from '../domain/types';
import { GENERATOR_VERSION } from '../domain/versions';
import {
  formatFinding,
  printJson,
  requirePositional,
  runCommandHandler,
  UsageError,
} from './shared';

const STATIC_METADATA_FIELDS = [
  'schema_version',
  'artifact_type',
  'generator',
  'generator_version',
  'payload_schema_version',
] as const;

export function extensionOf(outputPath: string): string | undefined {
  const index = outputPath.lastIndexOf('.');
  if (index <= 0) {
    return undefined;
  }
  return outputPath.slice(index + 1);
}

function resolveFormatId(outputPath: string): string {
  const supported = listValidatorFormatIds();
  const extension = extensionOf(outputPath);
  const formatId = supported.find((id) => id === extension);
  if (formatId === undefined) {
    throw new UsageError(
      `unsupported format: no registered validator for ${outputPath} (supported formats: ${supported.join(', ')})`,
    );
  }
  return formatId;
}

function sidecarPatchFor(
  formatId: string,
  sidecarResult: { state: string; sidecar?: SidecarMetadata },
): Record<string, unknown> {
  if (formatId === 'html' || sidecarResult.state !== 'valid') {
    return {};
  }
  return { render: sidecarResult.sidecar?.render };
}

export const validateCommand = defineCommand({
  meta: {
    name: 'validate',
    description: 'Validate a built visual artifact output.',
    version: GENERATOR_VERSION,
  },
  args: {
    output: {
      type: 'positional',
      required: false,
      description: 'Path to the built output file.',
    },
    json: {
      type: 'boolean',
      default: false,
      description: 'Print a single JSON document to stdout.',
    },
    checkFreshness: {
      type: 'boolean',
      default: false,
      description:
        'Re-verify the workspace files cited by the sidecar evidence fingerprints against the current workspace.',
    },
  },
  run: (ctx) =>
    runCommandHandler(() => {
      const output = requirePositional(ctx.args.output, 'output');
      const formatId = resolveFormatId(output);
      const bytes = requireReadableFile(output, 'output');
      const sidecarPath = sidecarPathFor(output);
      const sidecarResult = readSidecarFile(sidecarPath);
      const embedded =
        formatId === 'html' ? readEmbeddedMetadata(bytes) : undefined;
      const expectedMetadata: EmbeddedMetadata = embedded ?? {
        schema_version: 0,
        artifact_type: '',
        generator: '',
        generator_version: '',
        payload_schema_version: 0,
      };
      const validator = lookupValidator(formatId);
      const findings: Finding[] =
        formatId === 'html' || sidecarResult.state === 'valid'
          ? [
              ...validator.validate(
                {
                  formatId,
                  bytes,
                  sidecarPatch: sidecarPatchFor(formatId, sidecarResult),
                },
                expectedMetadata,
              ),
            ]
          : [];
      let freshness: ReturnType<typeof checkEvidenceFreshness> | undefined;
      if (sidecarResult.state === 'missing') {
        findings.push({
          code: SIDECAR_MISSING,
          severity: 'error',
          path: sidecarPath,
          message: `sidecar file is missing: ${sidecarPath}`,
        });
      } else if (sidecarResult.state === 'invalid') {
        findings.push({
          code: SIDECAR_INVALID,
          severity: 'error',
          path: sidecarPath,
          message: `sidecar file is invalid: ${sidecarResult.reason}`,
        });
      } else {
        const sidecar = sidecarResult.sidecar;
        const actualHash = sha256Hex(bytes);
        if (!('output_sha256' in sidecar)) {
          findings.push({
            code: SIDECAR_HASH_MISMATCH,
            severity: 'error',
            path: sidecarPath,
            message:
              'sidecar does not record output_sha256; the output bytes cannot be bound to the sidecar',
          });
        } else if (sidecar.output_sha256 !== actualHash) {
          findings.push({
            code: SIDECAR_HASH_MISMATCH,
            severity: 'error',
            path: sidecarPath,
            message: `sidecar output_sha256 ${sidecar.output_sha256} does not match the hash ${actualHash} of the output bytes`,
          });
        }
        if (embedded !== undefined) {
          const mismatched = STATIC_METADATA_FIELDS.filter(
            (field) => sidecar[field] !== embedded[field],
          );
          if (mismatched.length > 0) {
            findings.push({
              code: SIDECAR_METADATA_MISMATCH,
              severity: 'error',
              path: sidecarPath,
              message: `sidecar static metadata differs from the embedded metadata (fields: ${mismatched.join(', ')})`,
            });
          }
        }
        if (!('sidecar_seal' in sidecar)) {
          findings.push({
            code: SIDECAR_UNSEALED,
            severity: 'warning',
            path: sidecarPath,
            message:
              'sidecar carries no seal; metadata edits cannot be detected; rebuild with the current generator to seal it',
          });
        } else if (sidecar.sidecar_seal !== sidecarSealOf(sidecar)) {
          findings.push({
            code: SIDECAR_SEAL_MISMATCH,
            severity: 'error',
            path: sidecarPath,
            message: `sidecar seal ${sidecar.sidecar_seal} does not match the sidecar content; the sidecar changed after it was written`,
          });
        }
        if (ctx.args.checkFreshness) {
          freshness = checkEvidenceFreshness(sidecar, (relativePath) => {
            try {
              return readFileSync(join(process.cwd(), relativePath));
            } catch {
              return undefined;
            }
          });
          findings.push(...freshness.findings);
        }
        let requiredSourceTypes: readonly string[] | undefined;
        if (sidecar.artifact_type !== '') {
          try {
            requiredSourceTypes = lookupArtifactType(
              sidecar.artifact_type,
            ).requiredSourceTypes;
          } catch {
            findings.push({
              code: SIDECAR_ARTIFACT_TYPE_UNKNOWN,
              severity: 'error',
              path: sidecarPath,
              message: `sidecar artifact_type ${sidecar.artifact_type} is not a registered artifact type; the source adapter gate cannot be checked`,
            });
          }
        }
        if (
          requiredSourceTypes !== undefined &&
          !sidecar.sources.some((source) =>
            requiredSourceTypes.includes(source.source_type),
          )
        ) {
          const recorded = sidecar.sources
            .map((source) => source.source_type)
            .join(', ');
          findings.push({
            code: SOURCE_TYPE_DISALLOWED,
            severity: 'error',
            path: sidecarPath,
            message: `artifact type ${sidecar.artifact_type} requires a source adapter in: ${requiredSourceTypes.join(', ')} (sidecar sources: ${recorded === '' ? 'none' : recorded})`,
          });
        }
      }
      const errors = findings.filter(
        (finding) => finding.severity === 'error',
      ).length;
      if (ctx.args.json) {
        printJson({
          valid: errors === 0,
          outputPath: output,
          sidecarPath,
          evidenceFreshness: freshness,
          findings,
        });
      } else {
        for (const finding of findings) {
          console.log(formatFinding(finding));
        }
        if (freshness !== undefined) {
          console.log(
            `evidence freshness: ${freshness.checked} checked, ${freshness.stale} stale, ${freshness.missing} missing`,
          );
        }
      }
      if (errors > 0) {
        process.exitCode = 1;
      }
    }),
});
