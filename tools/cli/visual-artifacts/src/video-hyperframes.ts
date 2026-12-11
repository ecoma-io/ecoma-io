import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { isPlainObject } from './domain/canonical';
import { ArtifactError } from './domain/errors';
import { allowlistedEnv } from './video-process';

const workspaceRequire = createRequire(import.meta.url);

function hyperframesPackageDir(): string {
  return dirname(workspaceRequire.resolve('hyperframes/package.json'));
}

function hyperframesBinRelative(): string {
  const pkg: unknown = workspaceRequire('hyperframes/package.json');
  if (!isPlainObject(pkg) || !isPlainObject(pkg.bin)) {
    throw new ArtifactError(
      'hyperframes package.json does not declare a "bin" entry',
    );
  }
  const bin = pkg.bin.hyperframes;
  if (typeof bin !== 'string' || bin === '') {
    throw new ArtifactError(
      'hyperframes package.json does not declare a "hyperframes" bin',
    );
  }
  return bin;
}

function externalHyperframesBin(): string | undefined {
  const value = process.env.VA_HYPERFRAMES_BIN ?? '';
  return value.trim() === '' ? undefined : value;
}

export function hyperframesSpawnArgv(args: readonly string[]): string[] {
  const override = externalHyperframesBin();
  if (override !== undefined) {
    return [override, ...args];
  }
  return [
    process.execPath,
    join(hyperframesPackageDir(), hyperframesBinRelative()),
    ...args,
  ];
}

export function hyperframesVersion(): string {
  const pkg: unknown = workspaceRequire('hyperframes/package.json');
  if (!isPlainObject(pkg) || typeof pkg.version !== 'string') {
    throw new ArtifactError('cannot resolve the hyperframes package version');
  }
  return pkg.version;
}

export function staticFfmpegPath(): string | undefined {
  try {
    const value: unknown = workspaceRequire('ffmpeg-static');
    return typeof value === 'string' && value !== '' ? value : undefined;
  } catch {
    return undefined;
  }
}

export function staticFfprobePath(): string | undefined {
  try {
    const value: unknown = workspaceRequire('ffprobe-static');
    if (!isPlainObject(value)) {
      return undefined;
    }
    const path = value.path;
    return typeof path === 'string' && path !== '' ? path : undefined;
  } catch {
    return undefined;
  }
}

export function envTimeoutMs(envVar: string, defaultMs: number): number {
  const raw = process.env[envVar] ?? '';
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultMs;
}

export function envFlag(envVar: string): boolean {
  const raw = process.env[envVar] ?? '';
  return raw === '1' || raw.toLowerCase() === 'true';
}

export function hyperframesProcessEnv(
  base: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const env = allowlistedEnv(base);
  const ffmpegPath = staticFfmpegPath();
  if (ffmpegPath !== undefined) {
    env.HYPERFRAMES_FFMPEG_PATH = ffmpegPath;
  }
  const ffprobePath = staticFfprobePath();
  if (ffprobePath !== undefined) {
    env.HYPERFRAMES_FFPROBE_PATH = ffprobePath;
  }
  return env;
}
