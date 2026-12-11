import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

import type { EvidenceProbe } from './report-evidence';
import { contentDeclaresSymbol } from './symbol-declaration';

const LINE_COUNT_SIZE_LIMIT_BYTES = 5 * 1024 * 1024;

const GIT_CONFIG_ENV_KEYS = new Set([
  'GIT_CONFIG_GLOBAL',
  'GIT_CONFIG_SYSTEM',
  'GIT_CONFIG_NOSYSTEM',
]);

function gitEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([name, value]) =>
        value !== undefined &&
        (!name.startsWith('GIT_') || GIT_CONFIG_ENV_KEYS.has(name)),
    ),
  );
}

export interface EvidenceProbeOptions {
  readonly spawnGit?: (
    command: string,
    args: readonly string[],
    options: { cwd: string; env: NodeJS.ProcessEnv },
  ) => Pick<SpawnSyncReturns<string>, 'status' | 'error'>;
}

export function createEvidenceProbe(
  workspaceRoot: string,
  options: EvidenceProbeOptions = {},
): EvidenceProbe {
  const spawnGit = options.spawnGit ?? spawnSync;
  const root = resolve(workspaceRoot);
  let realRoot = root;
  try {
    realRoot = realpathSync(root);
  } catch {
    realRoot = root;
  }
  const insideOf = (base: string, candidate: string): boolean => {
    const rel = relative(base, candidate);
    return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
  };
  const resolveInside = (relativePath: string): string | undefined => {
    const absolute = resolve(root, relativePath);
    if (!insideOf(realRoot, absolute)) {
      return undefined;
    }
    let real: string;
    try {
      real = realpathSync(absolute);
    } catch {
      return undefined;
    }
    if (!insideOf(realRoot, real)) {
      return undefined;
    }
    return real;
  };
  return {
    fileExists(relativePath: string): boolean {
      const absolute = resolveInside(relativePath);
      if (absolute === undefined) {
        return false;
      }
      try {
        return statSync(absolute).isFile();
      } catch {
        return false;
      }
    },
    lineCount(relativePath: string): number | undefined {
      const absolute = resolveInside(relativePath);
      if (absolute === undefined) {
        return undefined;
      }
      try {
        const stat = statSync(absolute);
        if (!stat.isFile() || stat.size > LINE_COUNT_SIZE_LIMIT_BYTES) {
          return undefined;
        }
        const text = readFileSync(absolute, 'utf8');
        if (text === '') {
          return 0;
        }
        const segments = text.split('\n').length;
        return text.endsWith('\n') ? segments - 1 : segments;
      } catch {
        return undefined;
      }
    },
    declaresSymbol(relativePath: string, symbol: string): boolean | undefined {
      const absolute = resolveInside(relativePath);
      if (absolute === undefined) {
        return undefined;
      }
      let content: string;
      try {
        content = readFileSync(absolute, 'utf8');
      } catch {
        return undefined;
      }
      return contentDeclaresSymbol(content, absolute, symbol);
    },
    commitExists(ref: string): boolean | 'unknown' {
      const result = spawnGit('git', ['cat-file', '-e', `${ref}^{commit}`], {
        cwd: root,
        env: gitEnv(),
      });
      if (result.error !== undefined) {
        return 'unknown';
      }
      return result.status === 0;
    },
  };
}
