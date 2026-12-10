import { existsSync, mkdirSync, readdirSync, type Dirent } from 'node:fs';
import { join } from 'node:path';

import { ArtifactError } from './errors';
import { sidecarPathFor } from './sidecar';

export const DEFAULT_ARTIFACTS_ROOT = '.visuals-artifacts';
export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const ENTRY_DATETIME_PATTERN = '\\d{8}T\\d{6}(\\.\\d{3})?Z';
const MAX_ALLOCATION_ATTEMPTS = 5;

export interface SlugOutput {
  readonly outputDir: string;
  readonly outputPath: string;
  readonly sidecarPath: string;
}

export interface SlugAllocation extends SlugOutput {
  readonly at: Date;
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

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

function utcClockPrefix(at: Date): string {
  return `${at.getUTCFullYear()}${pad(at.getUTCMonth() + 1, 2)}${pad(
    at.getUTCDate(),
    2,
  )}T${pad(at.getUTCHours(), 2)}${pad(at.getUTCMinutes(), 2)}${pad(
    at.getUTCSeconds(),
    2,
  )}`;
}

export function slugTimestampOf(at: Date): string {
  return `${utcClockPrefix(at)}Z`;
}

export function slugTimestampOfMillis(at: Date): string {
  return `${utcClockPrefix(at)}.${pad(at.getUTCMilliseconds(), 3)}Z`;
}

function entryPaths(
  artifactsRoot: string,
  slug: string,
  formatId: string,
  timestamp: string,
): SlugOutput {
  const outputDir = join(artifactsRoot, `${timestamp}-${slug}`);
  const outputPath = join(outputDir, `${slug}.${formatId}`);
  return { outputDir, outputPath, sidecarPath: sidecarPathFor(outputPath) };
}

export function slugOutputPaths(
  artifactsRoot: string,
  slug: string,
  formatId: string,
  at: Date,
): SlugOutput {
  requireValidSlug(slug);
  return entryPaths(artifactsRoot, slug, formatId, slugTimestampOf(at));
}

export function allocateSlugOutput(
  artifactsRoot: string,
  slug: string,
  formatId: string,
  at: Date,
  clock: () => Date = () => new Date(),
): SlugAllocation {
  requireValidSlug(slug);
  ensureArtifactsRoot(artifactsRoot);
  for (let attempt = 1; attempt <= MAX_ALLOCATION_ATTEMPTS; attempt++) {
    const candidateAt = attempt === 1 ? at : clock();
    const timestamp =
      attempt === 1
        ? slugTimestampOf(candidateAt)
        : slugTimestampOfMillis(candidateAt);
    const paths = entryPaths(artifactsRoot, slug, formatId, timestamp);
    try {
      mkdirSync(paths.outputDir);
    } catch (error) {
      if (isErrnoException(error, 'EEXIST')) {
        continue;
      }
      throw new ArtifactError(
        `cannot create artifact directory ${paths.outputDir}: ${reasonOf(error)}`,
      );
    }
    return { ...paths, at: candidateAt };
  }
  throw new ArtifactError(
    `cannot allocate a free artifact directory for slug ${slug} under ${artifactsRoot} after ${MAX_ALLOCATION_ATTEMPTS} attempts`,
  );
}

function ensureArtifactsRoot(artifactsRoot: string): void {
  try {
    mkdirSync(artifactsRoot, { recursive: true });
  } catch (error) {
    throw new ArtifactError(
      `cannot create artifacts root ${artifactsRoot}: ${reasonOf(error)}`,
    );
  }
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
    if (isErrnoException(error, 'ENOENT')) {
      return undefined;
    }
    throw new ArtifactError(
      `cannot list artifacts root ${artifactsRoot}: ${reasonOf(error)}`,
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

function isErrnoException(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === code
  );
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
