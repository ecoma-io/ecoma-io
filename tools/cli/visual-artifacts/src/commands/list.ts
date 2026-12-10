import { defineCommand } from 'citty';

import {
  listArtifactTypes,
  listFormats,
  listRendererPairs,
  listSourceTypes,
} from '../domain/registry';
import { GENERATOR_VERSION } from '../domain/versions';
import { printJson, printPrettyJson, runCommandHandler } from './shared';

export const listCommand = defineCommand({
  meta: {
    name: 'list',
    description: 'List registered artifact types, formats and renderer pairs.',
    version: GENERATOR_VERSION,
  },
  args: {
    json: {
      type: 'boolean',
      default: false,
      description: 'Print compact JSON instead of pretty JSON.',
    },
  },
  run: (ctx) =>
    runCommandHandler(() => {
      const report = {
        types: listArtifactTypes().map((entry) => ({
          typeId: entry.typeId,
          payloadSchemaVersion: entry.payloadSchemaVersion,
          requiredSourceTypes: entry.requiredSourceTypes,
        })),
        formats: listFormats(),
        rendererPairs: listRendererPairs(),
        sourceTypes: listSourceTypes(),
      };
      if (ctx.args.json) {
        printJson(report);
      } else {
        printPrettyJson(report);
      }
    }),
});
