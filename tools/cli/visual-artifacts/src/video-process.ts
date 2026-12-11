import type { ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ProcessError, run } from '@workspace/process';
import type { RunResultWithText } from '@workspace/process';

import { ArtifactError } from './domain/errors';

export const VIDEO_INFO_MAX_BUFFER_BYTES = 4 * 1024 * 1024;
export const VIDEO_CHECK_MAX_BUFFER_BYTES = 4 * 1024 * 1024;
export const VIDEO_RENDER_MAX_BUFFER_BYTES = 16 * 1024 * 1024;
export const VIDEO_FFPROBE_MAX_BUFFER_BYTES = 16 * 1024 * 1024;

export const TERMINATE_DEFAULT_GRACE_MS = 5_000;

const ENGINE_ENV_EXACT = new Set([
  'PATH',
  'HOME',
  'TMPDIR',
  'LANG',
  'TZ',
  'DISPLAY',
  'WAYLAND_DISPLAY',
  'DBUS_SESSION_BUS_ADDRESS',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'CURL_CA_BUNDLE',
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'NO_PROXY',
  'https_proxy',
  'http_proxy',
  'no_proxy',
  'SYSTEMROOT',
  'WINDIR',
  'COMSPEC',
  'PATHEXT',
]);

const ENGINE_ENV_PREFIXES = ['XDG_', 'LC_', 'HYPERFRAMES_'];

export function allowlistedEnv(
  base: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    if (value === undefined) {
      continue;
    }
    if (
      ENGINE_ENV_EXACT.has(key) ||
      ENGINE_ENV_PREFIXES.some((prefix) => key.startsWith(prefix))
    ) {
      env[key] = value;
    }
  }

  return env;
}

const registeredTempDirs = new Set<string>();

export function createRegisteredTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  registeredTempDirs.add(dir);

  return dir;
}

export function releaseTempDir(dir: string): void {
  registeredTempDirs.delete(dir);
  rmSync(dir, { recursive: true, force: true });
}

export function cleanupRegisteredTempDirs(): void {
  for (const dir of [...registeredTempDirs]) {
    releaseTempDir(dir);
  }
}

const registeredChildren = new Set<ChildProcess>();

export function registerVideoChild(child: ChildProcess): void {
  registeredChildren.add(child);
}

export function unregisterVideoChild(child: ChildProcess): void {
  registeredChildren.delete(child);
}

function signalChildGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  const pid = child.pid;
  if (pid === undefined) {
    return;
  }
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      /* Empty */
    }
  }
}

function childGroupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0);

    return true;
  } catch {
    try {
      process.kill(pid, 0);

      return true;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code !== 'ESRCH';
    }
  }
}

export function terminateActiveVideoChildren(
  graceMs: number = TERMINATE_DEFAULT_GRACE_MS,
): Promise<void> {
  const children = [...registeredChildren];
  const pids = children
    .map((child) => child.pid)
    .filter((pid): pid is number => pid !== undefined);
  if (pids.length === 0) {
    return Promise.resolve();
  }
  for (const child of children) {
    signalChildGroup(child, 'SIGTERM');
  }

  return new Promise((resolve) => {
    const start = Date.now();
    const sweep = (): void => {
      const alive = pids.filter(childGroupAlive);
      if (alive.length === 0 || Date.now() - start >= graceMs) {
        for (const pid of alive) {
          try {
            process.kill(-pid, 'SIGKILL');
          } catch {
            try {
              process.kill(pid, 'SIGKILL');
            } catch {
              /* Empty */
            }
          }
        }
        resolve();

        return;
      }
      setTimeout(sweep, 100);
    };
    sweep();
  });
}

export interface VideoEngineCommand {
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly maxBufferBytes: number;
  readonly env: NodeJS.ProcessEnv;
}

export async function runVideoEngine(
  argv: readonly string[],
  options: VideoEngineCommand,
): Promise<RunResultWithText> {
  let child: ChildProcess | undefined;
  try {
    return await run([...argv], {
      cwd: options.cwd,
      env: options.env,
      timeoutMs: options.timeoutMs,
      maxBufferBytes: options.maxBufferBytes,
      processGroup: true,
      onSpawn: (spawned) => {
        child = spawned;
        registerVideoChild(spawned);
      },
    });
  } catch (error) {
    if (error instanceof ProcessError) {
      throw new ArtifactError(
        `video engine output exceeded the ${options.maxBufferBytes}-byte capture cap: ${argv.join(' ')}`,
        { cause: error },
      );
    }
    throw error;
  } finally {
    if (child !== undefined) {
      unregisterVideoChild(child);
    }
  }
}
