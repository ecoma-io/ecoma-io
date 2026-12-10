import { cpSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { errorMessage } from '@workspace/process';

import { ArtifactError } from '../domain/errors';
import type { RenderContext, RenderedOutput } from '../domain/types';
import { parseVideoDescriptor } from '../domain/types/video';
import {
  VIDEO_RENDER_MAX_BUFFER_BYTES,
  createRegisteredTempDir,
  releaseTempDir,
  runVideoEngine,
} from '../video-process';
import {
  envTimeoutMs,
  hyperframesProcessEnv,
  hyperframesSpawnArgv,
  hyperframesVersion,
} from '../video-hyperframes';

export const VIDEO_RENDER_TIMEOUT_MS = 300_000;

export function renderArgs(fps: number, outputPath: string): string[] {
  return [
    'render',
    '--fps',
    String(fps),
    '--no-best-effort',
    '--no-browser-gpu',
    '-o',
    outputPath,
  ];
}

export function renderSidecarPatch(
  descriptor: {
    fps: number;
    width: number;
    height: number;
    duration_s: number;
    compositionId: string;
  },
  engineVersion: string,
): Record<string, unknown> {
  return {
    render: {
      engine: 'hyperframes',
      engine_version: engineVersion,
      format_id: 'mp4',
      fps: descriptor.fps,
      width: descriptor.width,
      height: descriptor.height,
      duration_s: descriptor.duration_s,
      composition_id: descriptor.compositionId,
    },
  };
}

function truncated(value: string): string {
  return value.length > 400 ? `${value.slice(0, 400)}…` : value;
}

export const videoMp4Renderer = {
  typeId: 'video',
  formatId: 'mp4',
  async render(
    payload: unknown,
    context: RenderContext,
  ): Promise<RenderedOutput> {
    const descriptor = parseVideoDescriptor(payload);
    const sourceDir = resolve(context.workspaceRoot, descriptor.sourceDir);
    let sourceStat;
    try {
      sourceStat = statSync(sourceDir);
    } catch (error) {
      throw new ArtifactError(
        `cannot read the video project directory ${sourceDir}: ${errorMessage(error)}`,
      );
    }
    if (!sourceStat.isDirectory()) {
      throw new ArtifactError(
        `the video project source ${sourceDir} is not a directory`,
      );
    }
    const tempDir = createRegisteredTempDir('visual-artifacts-video-render-');
    const projectCopy = join(tempDir, basename(sourceDir));
    const outputPath = join(tempDir, 'artifact.mp4');
    try {
      try {
        cpSync(sourceDir, projectCopy, { recursive: true });
      } catch (error) {
        throw new ArtifactError(
          `cannot copy the video project ${sourceDir} to a temp directory: ${errorMessage(error)}`,
        );
      }
      const renderTimeoutMs = envTimeoutMs(
        'VA_VIDEO_RENDER_TIMEOUT_MS',
        VIDEO_RENDER_TIMEOUT_MS,
      );
      const result = await runVideoEngine(
        hyperframesSpawnArgv(renderArgs(descriptor.fps, outputPath)),
        {
          cwd: projectCopy,
          env: hyperframesProcessEnv(),
          timeoutMs: renderTimeoutMs,
          maxBufferBytes: VIDEO_RENDER_MAX_BUFFER_BYTES,
        },
      );
      if (
        result.timedOut ||
        result.spawnError !== undefined ||
        result.status !== 0
      ) {
        const reason = result.timedOut
          ? `command timed out after ${renderTimeoutMs} ms`
          : result.spawnError !== undefined
            ? `could not spawn hyperframes: ${result.spawnError.message}`
            : `exit code ${result.status === null ? 'null' : result.status}${
                result.stderr.trim() === ''
                  ? ''
                  : `: ${truncated(result.stderr)}`
              }`;
        throw new ArtifactError(
          `video render failed (${reason}). hint: run 'pnpm exec hyperframes browser ensure' once so the render browser is provisioned, and check that ffmpeg is available.`,
        );
      }
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(readFileSync(outputPath));
      } catch (error) {
        throw new ArtifactError(
          `hyperframes render exited 0 but the output file ${outputPath} is missing: ${errorMessage(error)}`,
        );
      }
      return {
        formatId: 'mp4',
        bytes,
        sidecarPatch: renderSidecarPatch(descriptor, hyperframesVersion()),
      };
    } finally {
      releaseTempDir(tempDir);
    }
  },
};
