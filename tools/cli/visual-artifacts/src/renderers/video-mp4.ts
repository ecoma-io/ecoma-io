import { cpSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { errorMessage } from '@workspace/process';

import { ArtifactError } from '../domain/errors';
import type { RenderContext, RenderedOutput } from '../domain/types';
import type {
  VideoDescriptor,
  VideoStoryboardPayload,
} from '../domain/types/video';
import { isStoryboardPayload, parseVideoPayload } from '../domain/types/video';
import {
  checkGeneratedProject,
  compileStoryboardProject,
} from '../video-storyboard/compiler';
import {
  VIDEO_INFO_MAX_BUFFER_BYTES,
  VIDEO_RENDER_MAX_BUFFER_BYTES,
  createRegisteredTempDir,
  releaseTempDir,
  runVideoEngine,
} from '../video-process';
import {
  envFlag,
  envTimeoutMs,
  hyperframesProcessEnv,
  hyperframesSpawnArgv,
  hyperframesVersion,
} from '../video-hyperframes';
import {
  VIDEO_INFO_TIMEOUT_MS,
  infoArgs,
  parseInfoJson,
  videoSubprocessTimeoutMs,
} from '../sources/video-project';

export const VIDEO_RENDER_TIMEOUT_MS = 300_000;

export function renderArgs(
  fps: number,
  outputPath: string,
  docker: boolean,
): string[] {
  return [
    'render',
    '--fps',
    String(fps),
    '--no-best-effort',
    '--no-browser-gpu',
    ...(docker ? ['--docker'] : []),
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

const RENDER_FAILURE_HINT =
  "hint: run 'pnpm exec hyperframes browser ensure' once so the render browser is provisioned, and check that ffmpeg is available.";

async function runEngine(
  argv: readonly string[],
  cwd: string,
  timeoutMs: number,
  maxBufferBytes: number,
) {
  return runVideoEngine(argv, {
    cwd,
    env: hyperframesProcessEnv(),
    timeoutMs,
    maxBufferBytes,
  });
}

function describeEngineFailure(
  timedOut: boolean,
  timeoutMs: number,
  spawnMessage: string | undefined,
  status: number | null,
  stderr: string,
): string {
  if (timedOut) {
    return `command timed out after ${timeoutMs} ms`;
  }
  if (spawnMessage !== undefined) {
    return `could not spawn hyperframes: ${spawnMessage}`;
  }
  return `exit code ${status === null ? 'null' : status}${
    stderr.trim() === '' ? '' : `: ${truncated(stderr)}`
  }`;
}

async function renderFromProject(
  projectDir: string,
  outputPath: string,
  descriptor: {
    fps: number;
    width: number;
    height: number;
    duration_s: number;
    compositionId: string;
  },
): Promise<Uint8Array> {
  const renderTimeoutMs = envTimeoutMs(
    'VA_VIDEO_RENDER_TIMEOUT_MS',
    VIDEO_RENDER_TIMEOUT_MS,
  );
  const result = await runEngine(
    hyperframesSpawnArgv(
      renderArgs(descriptor.fps, outputPath, envFlag('VA_VIDEO_DOCKER')),
    ),
    projectDir,
    renderTimeoutMs,
    VIDEO_RENDER_MAX_BUFFER_BYTES,
  );
  if (
    result.timedOut ||
    result.spawnError !== undefined ||
    result.status !== 0
  ) {
    throw new ArtifactError(
      `video render failed (${describeEngineFailure(result.timedOut, renderTimeoutMs, result.spawnError?.message, result.status, result.stderr)}). ${RENDER_FAILURE_HINT}`,
    );
  }
  try {
    return new Uint8Array(readFileSync(outputPath));
  } catch (error) {
    throw new ArtifactError(
      `hyperframes render exited 0 but the output file ${outputPath} is missing: ${errorMessage(error)}`,
    );
  }
}

async function renderV1Project(
  descriptor: VideoDescriptor,
  context: RenderContext,
): Promise<Uint8Array> {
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
    return await renderFromProject(projectCopy, outputPath, descriptor);
  } finally {
    releaseTempDir(tempDir);
  }
}

async function renderStoryboardProject(
  storyboardPayload: VideoStoryboardPayload,
  context: RenderContext,
): Promise<Uint8Array> {
  const tempDir = createRegisteredTempDir('visual-artifacts-video-storyboard-');
  const projectDir = join(tempDir, 'project');
  const outputPath = join(tempDir, 'artifact.mp4');
  try {
    const audioSources = (
      storyboardPayload.storyboard.narration?.tracks ?? []
    ).map((track) => resolve(context.workspaceRoot, track.src));
    const compiled = await compileStoryboardProject({
      payload: storyboardPayload,
      fps: storyboardPayload.fps,
      projectDir,
      audioSources,
    });
    checkGeneratedProject({
      projectDir,
      compositionId: storyboardPayload.compositionId,
      sceneIds: compiled.sceneIds,
      sceneFileNames: compiled.sceneFileNames,
    });
    const infoTimeoutMs = videoSubprocessTimeoutMs(VIDEO_INFO_TIMEOUT_MS);
    const infoResult = await runEngine(
      hyperframesSpawnArgv(infoArgs()),
      projectDir,
      infoTimeoutMs,
      VIDEO_INFO_MAX_BUFFER_BYTES,
    );
    if (
      infoResult.timedOut ||
      infoResult.spawnError !== undefined ||
      infoResult.status !== 0
    ) {
      throw new ArtifactError(
        `generated storyboard project failed hyperframes info (${describeEngineFailure(infoResult.timedOut, infoTimeoutMs, infoResult.spawnError?.message, infoResult.status, infoResult.stderr)}). hint: run 'pnpm exec hyperframes check --no-cache --no-browser-gpu' inside a copy of the generated project for details.`,
      );
    }
    const info = parseInfoJson(infoResult.stdout);
    if (
      info === undefined ||
      Math.abs(info.duration - compiled.durationS) > 1e-6 ||
      info.width !== storyboardPayload.width ||
      info.height !== storyboardPayload.height
    ) {
      throw new ArtifactError(
        `generated storyboard project does not match the compiled composition (hyperframes info reported ${info === undefined ? 'no fields' : `duration ${info.duration}, ${info.width}x${info.height}`}, expected duration ${compiled.durationS}, ${storyboardPayload.width}x${storyboardPayload.height})`,
      );
    }
    return await renderFromProject(projectDir, outputPath, {
      fps: storyboardPayload.fps,
      width: storyboardPayload.width,
      height: storyboardPayload.height,
      duration_s: compiled.durationS,
      compositionId: storyboardPayload.compositionId,
    });
  } finally {
    releaseTempDir(tempDir);
  }
}

export const videoMp4Renderer = {
  typeId: 'video',
  formatId: 'mp4',
  async render(
    payload: unknown,
    context: RenderContext,
  ): Promise<RenderedOutput> {
    const parsed = parseVideoPayload(payload);
    const bytes = isStoryboardPayload(parsed)
      ? await renderStoryboardProject(parsed, context)
      : await renderV1Project(parsed, context);
    return {
      formatId: 'mp4',
      bytes,
      sidecarPatch: renderSidecarPatch(
        isStoryboardPayload(parsed)
          ? {
              fps: parsed.fps,
              width: parsed.width,
              height: parsed.height,
              duration_s: parsed.duration_s,
              compositionId: parsed.compositionId,
            }
          : parsed,
        hyperframesVersion(),
      ),
    };
  },
};
