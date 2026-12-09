import { defineCommand } from 'citty';

import {
  readEmbeddedMetadata,
  readSidecarFile,
  requireReadableFile,
} from '../domain/artifact-files';
import { sidecarPathFor } from '../domain/sidecar';
import { GENERATOR_VERSION } from '../domain/versions';
import {
  printJson,
  printPrettyJson,
  requirePositional,
  runCommandHandler,
} from './shared';

export const inspectCommand = defineCommand({
  meta: {
    name: 'inspect',
    description:
      'Print the embedded metadata and sidecar summary of an output.',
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
      description: 'Print compact JSON instead of pretty JSON.',
    },
  },
  run: (ctx) =>
    runCommandHandler(() => {
      const output = requirePositional(ctx.args.output, 'output');
      const bytes = requireReadableFile(output, 'output');
      const sidecarPath = sidecarPathFor(output);
      const sidecarResult = readSidecarFile(sidecarPath);
      const embedded = output.endsWith('.mp4')
        ? undefined
        : readEmbeddedMetadata(bytes);
      const report = {
        outputPath: output,
        metadata: embedded ?? null,
        sidecar: {
          path: sidecarPath,
          state: sidecarResult.state,
          reason:
            sidecarResult.state === 'invalid' ? sidecarResult.reason : null,
          metadata:
            sidecarResult.state === 'valid' ? sidecarResult.sidecar : null,
        },
      };
      if (ctx.args.json) {
        printJson(report);
      } else {
        printPrettyJson(report);
      }
    }),
});
