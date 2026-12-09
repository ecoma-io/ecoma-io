import { existsSync, readdirSync, type Dirent } from 'node:fs';
import { join } from 'node:path';

import { ArtifactError } from './errors';
import { sidecarPathFor } from './sidecar';

export const DEFAULT_ARTIFACTS_ROOT = '.visuals-artifacts';
export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ENTRY_DATETIME_PATTERN = '\\d{8}T\\d{6}Z';

export interface SlugOutput {
  readonly outputDir: string;
  readonly outputPath: string;
  readonly sidecarPath: string;
}

export function artifactsRootFromEnv(env: NodeJS.ProcessEnv): string {
  return env.VA_ARTIFACTS_DIR ?? DEFAULT_ARTIFACTS_ROOT;
}

function requireValidSlug(slug: string): void {
  if (!SLUG_PATTERN.test(slug)) {
    throw new ArtifactError(
      `invalid artifact slug: ${slug} (expected lowercase kebab-case: letters, digits, hyphen)`,
    );
  }
}

export function slugTimestampOf(at: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${at.getUTCFullYear()}${pad(at.getUTCMonth() + 1)}${pad(
    at.getUTCDate(),
  )}T${pad(at.getUTCHours())}${pad(at.getUTCMinutes())}${pad(
    at.getUTCSeconds(),
  )}Z`;
}

export function slugOutputPaths(
  artifactsRoot: string,
  slug: string,
  formatId: string,
  at: Date,
): SlugOutput {
  requireValidSlug(slug);
  const outputDir = join(artifactsRoot, `${slugTimestampOf(at)}-${slug}`);
  const outputPath = join(outputDir, `${slug}.${formatId}`);
  return { outputDir, outputPath, sidecarPath: sidecarPathFor(outputPath) };
}

export function latestPriorSidecarPath(
  artifactsRoot: string,
  slug: string,
  formatId: string,
  excludeOutputDir: string,
): string | undefined {
  requireValidSlug(slug);
  const entryPattern = new RegExp(`^${ENTRY_DATETIME_PATTERN}-${slug}$`);
  let entries: Dirent[];
  try {
    entries = readdirSync(artifactsRoot, { withFileTypes: true });
  } catch (error) {
    if (isEnoent(error)) {
      return undefined;
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new ArtifactError(
      `cannot list artifacts root ${artifactsRoot}: ${reason}`,
    );
  }
  const priorDirs = entries
    .filter(
      (entry) =>
        entry.isDirectory() &&
        entryPattern.test(entry.name) &&
        join(artifactsRoot, entry.name) !== excludeOutputDir,
    )
    .map((entry) => entry.name)
    .sort()
    .reverse();
  for (const name of priorDirs) {
    const sidecarPath = sidecarPathFor(
      join(artifactsRoot, name, `${slug}.${formatId}`),
    );
    if (existsSync(sidecarPath)) {
      return sidecarPath;
    }
  }
  return undefined;
}

function isEnoent(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'ENOENT'
  );
}
