import { defineCommand } from 'citty';
import { rmdirSync } from 'node:fs';

import {
  allocateSlugOutput,
  artifactsRootFromEnv,
  latestPriorSidecarPath,
  SLUG_PATTERN,
} from '../domain/artifact-storage';
import { build } from '../domain/build';
import { listFormats } from '../domain/registry';
import type { SourceRef } from '../domain/types';
import { GENERATOR_VERSION } from '../domain/versions';
import {
  formatFinding,
  printJson,
  requireOption,
  requirePositional,
  runCommandHandler,
  UsageError,
} from './shared';

export const buildCommand = defineCommand({
  meta: {
    name: 'build',
    description: 'Build a visual artifact from a source file.',
    version: GENERATOR_VERSION,
  },
  args: {
    source: {
      type: 'positional',
      required: false,
      description:
        'Path to the source JSON file (Artifact Model wrapper) or video project directory; required for --source-type inline and video-project.',
    },
    sourceType: {
      type: 'string',
      default: 'inline',
      description:
        'Source adapter id: inline (default), nx-graph, ui-foundation or video-project.',
    },
    out: {
      type: 'string',
      required: false,
      description: 'Output file path.',
    },
    slug: {
      type: 'string',
      required: false,
      description:
        'Store the artifact under <artifacts-root>/<utc-timestamp>-<slug>/<slug>.<format> instead of --out.',
    },
    format: {
      type: 'string',
      default: 'html',
      description: 'Output format id.',
    },
    json: {
      type: 'boolean',
      default: false,
      description: 'Print a single JSON document to stdout.',
    },
  },
  run: (ctx) =>
    runCommandHandler(async () => {
      const sourceType = ctx.args.sourceType;
      if (
        sourceType !== 'inline' &&
        sourceType !== 'nx-graph' &&
        sourceType !== 'video-project' &&
        sourceType !== 'ui-foundation'
      ) {
        throw new UsageError(
          `unknown source type: ${sourceType} (expected: inline, nx-graph, ui-foundation, video-project)`,
        );
      }
      let sourceRef: SourceRef;
      if (sourceType === 'nx-graph' || sourceType === 'ui-foundation') {
        if (ctx.args.source !== undefined) {
          throw new UsageError(
            `--source-type ${sourceType} does not take a source argument`,
          );
        }
        sourceRef = { kind: sourceType };
      } else {
        sourceRef = {
          kind: sourceType,
          path: requirePositional(ctx.args.source, 'source'),
        };
      }
      const out = ctx.args.out;
      const slug = ctx.args.slug;
      if (slug !== undefined && out !== undefined) {
        throw new UsageError('--out and --slug are mutually exclusive');
      }
      const formatId = ctx.args.format;
      const availableFormats = listFormats();
      if (!availableFormats.includes(formatId)) {
        throw new UsageError(
          `unknown --format: ${formatId} (available formats: ${availableFormats.join(', ')})`,
        );
      }
      const createdAt = new Date();
      let outputPath: string;
      let createdAtIso = createdAt.toISOString();
      let previousSidecarPath: string | undefined;
      let allocatedOutputDir: string | undefined;
      if (slug !== undefined) {
        if (!SLUG_PATTERN.test(slug)) {
          throw new UsageError(
            `invalid --slug: ${slug} (expected lowercase kebab-case: letters, digits, hyphen)`,
          );
        }
        const artifactsRoot = artifactsRootFromEnv(process.env);
        const allocation = allocateSlugOutput(
          artifactsRoot,
          slug,
          formatId,
          createdAt,
        );
        outputPath = allocation.outputPath;
        createdAtIso = allocation.at.toISOString();
        allocatedOutputDir = allocation.outputDir;
        previousSidecarPath = latestPriorSidecarPath(
          artifactsRoot,
          slug,
          formatId,
          allocation.outputDir,
        );
      } else {
        outputPath = requireOption(out, 'out');
        if (outputPath.endsWith('.va.json')) {
          throw new UsageError(
            '--out must not end with .va.json: the sidecar path is reserved for generated sidecars',
          );
        }
      }
      let summary;
      try {
        summary = await build({
          sourceRef,
          outputPath,
          formatId,
          createdAtIso,
          previousSidecarPath,
          context: { workspaceRoot: process.cwd(), log: () => undefined },
        });
      } catch (error) {
        if (allocatedOutputDir !== undefined) {
          try {
            rmdirSync(allocatedOutputDir);
          } catch {
            /* Empty */
          }
        }
        throw error;
      }
      if (allocatedOutputDir !== undefined && !summary.written) {
        try {
          rmdirSync(allocatedOutputDir);
        } catch {
          /* Empty */
        }
      }
      const errors = summary.findings.filter(
        (finding) => finding.severity === 'error',
      ).length;
      const warnings = summary.findings.length - errors;
      if (ctx.args.json) {
        printJson({
          written: summary.written,
          outputPath: summary.outputPath,
          sidecarPath: summary.sidecarPath,
          findings: summary.findings,
          sourceFingerprints: summary.sourceFingerprints,
          driftedSources: summary.driftedSources,
        });
      } else {
        const driftSuffix = summary.driftedSources
          .map((sourceType) => `; drift: ${sourceType}`)
          .join('');
        console.log(
          summary.written
            ? `wrote ${summary.outputPath} (${errors} errors, ${warnings} warnings)${driftSuffix}`
            : `not written: ${summary.outputPath} (${errors} errors, ${warnings} warnings)${driftSuffix}`,
        );
        for (const finding of summary.findings) {
          console.log(formatFinding(finding));
        }
      }
      if (errors > 0) {
        process.exitCode = 1;
      }
    }),
});
