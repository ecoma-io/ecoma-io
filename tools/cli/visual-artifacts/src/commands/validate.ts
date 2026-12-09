import { defineCommand } from 'citty';

import {
  SIDECAR_INVALID,
  SIDECAR_METADATA_MISMATCH,
  SIDECAR_MISSING,
} from '../domain/codes';
import {
  readEmbeddedMetadata,
  readSidecarFile,
  requireReadableFile,
} from '../domain/artifact-files';
import { lookupValidator } from '../domain/registry';
import { sidecarPathFor } from '../domain/sidecar';
import type { EmbeddedMetadata, Finding } from '../domain/types';
import { GENERATOR_VERSION } from '../domain/versions';
import {
  formatFinding,
  printJson,
  requirePositional,
  runCommandHandler,
  UsageError,
} from './shared';

const VALIDATE_FORMAT_ID = 'html';

const STATIC_METADATA_FIELDS = [
  'schema_version',
  'artifact_type',
  'generator_version',
  'payload_schema_version',
] as const;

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
  },
  run: (ctx) =>
    runCommandHandler(() => {
      const output = requirePositional(ctx.args.output, 'output');
      if (output.endsWith('.mp4')) {
        throw new UsageError(
          'unsupported format: validating video outputs is not supported; mp4 outputs are verified against their render metadata during build',
        );
      }
      const bytes = requireReadableFile(output, 'output');
      const sidecarPath = sidecarPathFor(output);
      const sidecarResult = readSidecarFile(sidecarPath);
      const embedded = readEmbeddedMetadata(bytes);
      const expectedMetadata: EmbeddedMetadata = embedded ?? {
        schema_version: 0,
        artifact_type: '',
        generator: '',
        generator_version: '',
        payload_schema_version: 0,
      };
      const validator = lookupValidator(VALIDATE_FORMAT_ID);
      const findings: Finding[] = [
        ...validator.validate(
          { formatId: VALIDATE_FORMAT_ID, bytes, sidecarPatch: {} },
          expectedMetadata,
        ),
      ];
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
      } else if (embedded !== undefined) {
        const mismatched = STATIC_METADATA_FIELDS.filter(
          (field) => sidecarResult.sidecar[field] !== embedded[field],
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
      const errors = findings.filter(
        (finding) => finding.severity === 'error',
      ).length;
      if (ctx.args.json) {
        printJson({
          valid: errors === 0,
          outputPath: output,
          sidecarPath,
          findings,
        });
      } else {
        for (const finding of findings) {
          console.log(formatFinding(finding));
        }
      }
      if (errors > 0) {
        process.exitCode = 1;
      }
    }),
});
