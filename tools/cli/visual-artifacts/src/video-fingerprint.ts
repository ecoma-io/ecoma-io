import { createHash } from 'node:crypto';
import {
  closeSync,
  lstatSync,
  openSync,
  readSync,
  readlinkSync,
  readdirSync,
} from 'node:fs';
import { join, sep } from 'node:path';

import { fingerprint } from './domain/canonical';

const HASH_CHUNK_BYTES = 1024 * 1024;
const HYPERFRAMES_DIR = '.hyperframes';

export interface ProjectFileEntry {
  readonly path: string;
  readonly hash: string;
}

export interface ProjectFingerprintHooks {
  readonly beforeFileHash?: (absolutePath: string) => void;
}

export interface ProjectWalkResult {
  readonly files: readonly ProjectFileEntry[];
  readonly changedDuringWalk: string | undefined;
}

export interface VideoDescriptorIdentity {
  readonly title: string;
  readonly compositionId: string;
  readonly duration_s: number;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
}

function normalizeRelPath(value: string): string {
  return value.normalize('NFC').split(sep).join('/');
}

function hashFileContent(path: string): string {
  const hash = createHash('sha256');
  const chunk = Buffer.alloc(HASH_CHUNK_BYTES);
  const fd = openSync(path, 'r');
  try {
    for (;;) {
      const bytes = readSync(fd, chunk, 0, chunk.length, null);
      if (bytes === 0) {
        break;
      }
      hash.update(chunk.subarray(0, bytes));
    }
  } finally {
    closeSync(fd);
  }

  return hash.digest('hex');
}

function hashLinkTarget(path: string): string {
  const target = normalizeRelPath(readlinkSync(path));

  return createHash('sha256').update(target).digest('hex');
}

export function collectProjectFiles(
  root: string,
  hooks: ProjectFingerprintHooks = {},
): ProjectWalkResult {
  const files: ProjectFileEntry[] = [];
  let changedDuringWalk: string | undefined;

  const pushFile = (rel: string, absolute: string): boolean => {
    try {
      const before = lstatSync(absolute);
      hooks.beforeFileHash?.(absolute);
      const hash = hashFileContent(absolute);
      const after = lstatSync(absolute);
      if (before.size !== after.size || before.mtimeMs !== after.mtimeMs) {
        changedDuringWalk = rel;

        return false;
      }
      files.push({ path: rel, hash });

      return true;
    } catch {
      changedDuringWalk = rel;

      return false;
    }
  };

  const walk = (current: string, relPrefix: string): boolean => {
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      changedDuringWalk = relPrefix === '' ? '.' : relPrefix;

      return false;
    }
    for (const entry of entries) {
      const rel = normalizeRelPath(
        relPrefix === '' ? entry.name : `${relPrefix}/${entry.name}`,
      );
      const absolute = join(current, entry.name);
      if (entry.isSymbolicLink()) {
        let linkHash: string;
        try {
          linkHash = hashLinkTarget(absolute);
        } catch {
          changedDuringWalk = rel;

          return false;
        }
        files.push({ path: rel, hash: linkHash });
        continue;
      }
      if (entry.isDirectory()) {
        if (entry.name === HYPERFRAMES_DIR) {
          continue;
        }
        if (!walk(absolute, rel)) {
          return false;
        }
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      if (!pushFile(rel, absolute)) {
        return false;
      }
    }

    return true;
  };

  walk(root, '');
  if (changedDuringWalk !== undefined) {
    return { files: [], changedDuringWalk };
  }
  files.sort((left, right) =>
    left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
  );

  return { files, changedDuringWalk };
}

export function videoContentFingerprint(
  identity: VideoDescriptorIdentity,
  files: readonly ProjectFileEntry[],
): string {
  return fingerprint({
    descriptor: identity,
    files: files.map((file) => [file.path, file.hash]),
  });
}
