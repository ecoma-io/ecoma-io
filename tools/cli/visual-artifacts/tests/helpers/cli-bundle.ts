import { buildSync } from 'esbuild';
import { mkdirSync, renameSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../..');
const BUNDLE_DIR = join(WORKSPACE_ROOT, '.cache/vitest/visual-artifacts-cli');

const bundlePaths = new Map<string, string>();

export function bundledCliPath(entryPath: string, tsconfig?: string): string {
  const cacheKey =
    tsconfig === undefined ? entryPath : `${entryPath}:${tsconfig}`;
  const cached = bundlePaths.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }
  mkdirSync(BUNDLE_DIR, { recursive: true });
  const entryName = basename(entryPath)
    .replace(/\.mts$/u, '')
    .replace(/\.ts$/u, '');
  const outfile = join(BUNDLE_DIR, `${entryName}.mjs`);
  const staged = `${outfile}.${process.pid}.tmp`;
  try {
    buildSync({
      entryPoints: [entryPath],
      absWorkingDir: WORKSPACE_ROOT,
      tsconfig,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
      packages: 'external',
      outfile: staged,
      logLevel: 'silent',
    });
    renameSync(staged, outfile);
  } finally {
    rmSync(staged, { force: true });
  }
  bundlePaths.set(cacheKey, outfile);
  return outfile;
}
