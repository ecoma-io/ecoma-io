import { cpSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';

import { errorMessage, run } from '@workspace/process';
import { JSDOM } from 'jsdom';

import { isPlainObject, fingerprint } from '../domain/canonical';
import { VIDEO_CHECK_FAILED, VIDEO_SOURCE_MISSING } from '../domain/codes';
import { ArtifactError } from '../domain/errors';
import { SUPPORTED_SCHEMA_VERSION } from '../domain/versions';
import type {
  AdapterContext,
  AdapterOutput,
  Finding,
  SourceAdapter,
  SourceRef,
} from '../domain/types';
import { videoArtifactType } from '../domain/types/video';
import {
  envTimeoutMs,
  hyperframesProcessEnv,
  hyperframesSpawnArgv,
} from '../video-hyperframes';

export const VIDEO_INFO_TIMEOUT_MS = 60_000;
export const VIDEO_CHECK_TIMEOUT_MS = 120_000;
export const DEFAULT_FPS = 30;

export interface HyperframesInfoFields {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly duration: number;
}

export interface RootComposition {
  readonly id: string;
  readonly dataFps: number | undefined;
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function parseInfoJson(raw: string): HyperframesInfoFields | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isPlainObject(parsed)) {
    return undefined;
  }
  const name = parsed.name;
  const width = parsed.width;
  const height = parsed.height;
  const duration = parsed.duration;
  if (typeof name !== 'string' || name === '') {
    return undefined;
  }
  if (!isPositiveNumber(width) || !isPositiveNumber(height)) {
    return undefined;
  }
  if (!isPositiveNumber(duration)) {
    return undefined;
  }
  return { name, width, height, duration };
}

export function rootCompositionsOf(html: string): RootComposition[] {
  const dom = new JSDOM(html);
  const document = dom.window.document;
  const compositions: RootComposition[] = [];
  for (const element of Array.from(
    document.querySelectorAll('[data-composition-id]'),
  )) {
    const parent = element.parentElement;
    if (parent !== null && parent.closest('[data-composition-id]') !== null) {
      continue;
    }
    const id = element.getAttribute('data-composition-id') ?? '';
    const rawFps = element.getAttribute('data-fps');
    let dataFps: number | undefined;
    if (rawFps !== null && rawFps.trim() !== '') {
      const parsed = Number.parseFloat(rawFps);
      if (Number.isFinite(parsed) && parsed > 0) {
        dataFps = parsed;
      }
    }
    compositions.push({ id, dataFps });
  }
  return compositions;
}

export function effectiveFps(dataFps: number | undefined): number {
  return dataFps !== undefined && dataFps > 0 ? dataFps : DEFAULT_FPS;
}

function finding(code: string, message: string): Finding {
  return { code, severity: 'error', message };
}

export function videoSubprocessTimeoutMs(defaultMs: number): number {
  return envTimeoutMs('VA_VIDEO_CHECK_TIMEOUT_MS', defaultMs);
}

function truncated(value: string): string {
  return value.length > 400 ? `${value.slice(0, 400)}…` : value;
}

interface VideoSubprocessResult {
  readonly timedOut: boolean;
  readonly spawnMessage: string | undefined;
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function describeFailure(result: VideoSubprocessResult): string {
  if (result.timedOut) {
    return 'command timed out';
  }
  if (result.spawnMessage !== undefined) {
    return `could not spawn hyperframes: ${result.spawnMessage}`;
  }
  const stderr = result.stderr.trim();
  return stderr === ''
    ? `exit code ${result.status === null ? 'null' : result.status}`
    : `exit code ${result.status === null ? 'null' : result.status}: ${truncated(stderr)}`;
}

export function infoArgs(): string[] {
  return ['info', '--json'];
}

export function checkArgs(): string[] {
  return ['check', '--no-cache', '--no-browser-gpu'];
}

async function runHyperframes(
  args: readonly string[],
  cwd: string,
  timeoutMs: number,
): Promise<VideoSubprocessResult> {
  const result = await run(hyperframesSpawnArgv(args), {
    cwd,
    env: hyperframesProcessEnv(),
    timeoutMs,
  });
  return {
    timedOut: result.timedOut,
    spawnMessage: result.spawnError?.message,
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function adapterOutput(
  ref: SourceRef,
  payload: unknown,
  findings: Finding[],
): AdapterOutput {
  return {
    payload,
    fingerprint: fingerprint(payload),
    provenance: { sourceType: 'video-project', ref },
    findings,
  };
}

export const videoProjectSourceAdapter: SourceAdapter = {
  sourceType: 'video-project',
  artifactTypeIds: ['video'],
  async load(ref: SourceRef, context: AdapterContext) {
    if (ref.kind !== 'video-project') {
      throw new ArtifactError(
        `source adapter video-project requires a source ref of kind video-project, got ${ref.kind}`,
      );
    }
    const projectDir = resolve(context.workspaceRoot, ref.path);
    let projectStat;
    try {
      projectStat = statSync(projectDir);
    } catch (error) {
      throw new ArtifactError(
        `cannot read video project directory ${projectDir}: ${errorMessage(error)}`,
      );
    }
    if (!projectStat.isDirectory()) {
      throw new ArtifactError(
        `video project source ${projectDir} is not a directory`,
      );
    }
    const tempDir = mkdtempSync(join(tmpdir(), 'visual-artifacts-video-'));
    const projectCopy = join(tempDir, basename(projectDir));
    const findings: Finding[] = [];
    const failWith = (payload: unknown): AdapterOutput =>
      adapterOutput(ref, payload, findings);
    try {
      try {
        cpSync(projectDir, projectCopy, { recursive: true });
      } catch (error) {
        throw new ArtifactError(
          `cannot copy video project ${projectDir} to a temp directory: ${errorMessage(error)}`,
        );
      }
      let indexHtml: string;
      try {
        indexHtml = readFileSync(join(projectCopy, 'index.html'), 'utf8');
      } catch (error) {
        throw new ArtifactError(
          `cannot read video project index.html: ${errorMessage(error)}`,
        );
      }
      const roots = rootCompositionsOf(indexHtml);
      if (roots.length !== 1) {
        findings.push(
          finding(
            VIDEO_SOURCE_MISSING,
            `expected exactly one root composition element [data-composition-id] in index.html, found ${roots.length}`,
          ),
        );
        return failWith({});
      }
      const root = roots[0];
      if (root === undefined || root.id === '') {
        findings.push(
          finding(
            VIDEO_SOURCE_MISSING,
            'the root composition element has an empty data-composition-id',
          ),
        );
        return failWith({});
      }
      const infoResult = await runHyperframes(
        infoArgs(),
        projectCopy,
        videoSubprocessTimeoutMs(VIDEO_INFO_TIMEOUT_MS),
      );
      if (
        infoResult.timedOut ||
        infoResult.spawnMessage !== undefined ||
        infoResult.status !== 0
      ) {
        findings.push(
          finding(
            VIDEO_SOURCE_MISSING,
            `hyperframes info failed: ${describeFailure(infoResult)}`,
          ),
        );
        return failWith({});
      }
      const info = parseInfoJson(infoResult.stdout);
      if (info === undefined) {
        findings.push(
          finding(
            VIDEO_SOURCE_MISSING,
            'hyperframes info output is missing the required fields (name, width, height, duration)',
          ),
        );
        return failWith({});
      }
      const checkResult = await runHyperframes(
        checkArgs(),
        projectCopy,
        videoSubprocessTimeoutMs(VIDEO_CHECK_TIMEOUT_MS),
      );
      if (
        checkResult.timedOut ||
        checkResult.spawnMessage !== undefined ||
        checkResult.status !== 0
      ) {
        findings.push(
          finding(
            VIDEO_CHECK_FAILED,
            `hyperframes check failed: ${describeFailure(checkResult)}`,
          ),
        );
        return failWith({});
      }
      const descriptor = {
        title: info.name,
        compositionId: root.id,
        duration_s: info.duration,
        width: info.width,
        height: info.height,
        fps: effectiveFps(root.dataFps),
        sourceDir: relative(context.workspaceRoot, projectDir),
      };
      return adapterOutput(
        ref,
        {
          schema_version: SUPPORTED_SCHEMA_VERSION,
          artifact_type: videoArtifactType.typeId,
          payload: descriptor,
        },
        findings,
      );
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  },
};
