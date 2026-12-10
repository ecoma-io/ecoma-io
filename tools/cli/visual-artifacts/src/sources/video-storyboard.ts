import { readFileSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

import { errorMessage } from '@workspace/process';

import { fingerprint, isPlainObject } from '../domain/canonical';
import { STORYBOARD_INVALID, STORYBOARD_REF_INVALID } from '../domain/codes';
import { ArtifactError } from '../domain/errors';
import { SUPPORTED_SCHEMA_VERSION } from '../domain/versions';
import type {
  AdapterContext,
  AdapterOutput,
  Finding,
  SourceAdapter,
  SourceRef,
} from '../domain/types';
import {
  isStoryboardPayload,
  parseVideoPayload,
  videoArtifactType,
} from '../domain/types/video';
import type { VideoStoryboardPayload } from '../domain/types/video';
import { findExternalUrls } from './video-project';
import {
  STORYBOARD_FPS_VALUES,
  sceneSlots,
  secondsFor,
  totalSceneFrames,
} from '../video-storyboard/frames';
import type { StoryboardAudioFact } from '../video-storyboard/validate';
import { validateStoryboard } from '../video-storyboard/validate';
import {
  VIDEO_FFPROBE_MAX_BUFFER_BYTES,
  allowlistedEnv,
  runVideoEngine,
} from '../video-process';
import { staticFfprobePath } from '../video-hyperframes';

export const STORYBOARD_AUDIO_PROBE_TIMEOUT_MS = 30_000;

function finding(
  code: string,
  path: string,
  message: string,
  severity: Finding['severity'] = 'error',
): Finding {
  return { code, severity, path, message };
}

function resolveInside(
  baseDir: string,
  value: string,
  workspaceRoot: string,
): string | undefined {
  const abs = resolve(baseDir, value);
  const rel = relative(workspaceRoot, abs);
  if (rel.startsWith('..') || isAbsolute(rel) || rel === '') {
    return undefined;
  }
  return abs;
}

async function probeAudioDurationS(
  audioPath: string,
): Promise<number | undefined> {
  const ffprobe = staticFfprobePath();
  if (ffprobe === undefined) {
    return undefined;
  }
  const result = await runVideoEngine(
    [
      ffprobe,
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      audioPath,
    ],
    {
      cwd: process.cwd(),
      env: allowlistedEnv(),
      timeoutMs: STORYBOARD_AUDIO_PROBE_TIMEOUT_MS,
      maxBufferBytes: VIDEO_FFPROBE_MAX_BUFFER_BYTES,
    },
  );
  if (
    result.timedOut ||
    result.spawnError !== undefined ||
    result.status !== 0
  ) {
    return undefined;
  }
  const duration = Number.parseFloat(result.stdout.trim());
  return Number.isFinite(duration) && duration > 0 ? duration : undefined;
}

function resolvePayloadRefs(
  value: unknown,
  baseDir: string,
  workspaceRoot: string,
  out: Finding[],
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) =>
      resolvePayloadRefs(item, baseDir, workspaceRoot, out),
    );
  }
  if (!isPlainObject(value)) {
    return value;
  }
  const next: Record<string, unknown> = { ...value };
  const ref = next.payload_ref;
  if (ref !== undefined) {
    if (next.payload !== undefined) {
      out.push(
        finding(
          STORYBOARD_REF_INVALID,
          'payload_ref',
          'payload_ref and payload are mutually exclusive on the same diagram scene',
        ),
      );
      return next;
    }
    if (typeof ref !== 'string' || ref === '') {
      out.push(
        finding(
          STORYBOARD_REF_INVALID,
          'payload_ref',
          'must be a non-empty relative path',
        ),
      );
      return next;
    }
    const resolved = resolveInside(baseDir, ref, workspaceRoot);
    if (resolved === undefined) {
      out.push(
        finding(
          STORYBOARD_REF_INVALID,
          'payload_ref',
          `${ref} escapes the workspace root`,
        ),
      );
      return next;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(resolved, 'utf8'));
    } catch (error) {
      out.push(
        finding(
          STORYBOARD_REF_INVALID,
          'payload_ref',
          `cannot read codebase-map payload ${ref}: ${errorMessage(error)}`,
        ),
      );
      return next;
    }
    delete next.payload_ref;
    next.payload = resolvePayloadRefs(parsed, baseDir, workspaceRoot, out);
    return next;
  }
  for (const [key, nested] of Object.entries(next)) {
    next[key] = resolvePayloadRefs(nested, baseDir, workspaceRoot, out);
  }
  return next;
}

async function resolveAudioSources(
  payload: VideoStoryboardPayload,
  documentDir: string,
  workspaceRoot: string,
  out: Finding[],
): Promise<{
  resolved: readonly string[];
  facts: readonly StoryboardAudioFact[];
}> {
  const tracks = payload.storyboard.narration?.tracks ?? [];
  const resolved: string[] = [];
  const facts: StoryboardAudioFact[] = [];
  for (const track of tracks) {
    const abs = resolveInside(documentDir, track.src, workspaceRoot);
    if (abs === undefined) {
      out.push(
        finding(
          STORYBOARD_REF_INVALID,
          'src',
          `${track.src} escapes the workspace root`,
        ),
      );
      resolved.push('');
      facts.push({ exists: false, durationS: undefined });
      continue;
    }
    let exists: boolean;
    try {
      exists = statSync(abs).isFile();
    } catch {
      exists = false;
    }
    resolved.push(abs);
    facts.push({
      exists,
      durationS: exists ? await probeAudioDurationS(abs) : undefined,
    });
  }
  return { resolved, facts };
}

function normalizedStoryboard(
  payload: VideoStoryboardPayload,
  audioSources: readonly string[],
  workspaceRoot: string,
): VideoStoryboardPayload {
  const narration = payload.storyboard.narration;
  if (narration === undefined) {
    return payload;
  }
  const tracks = narration.tracks.map((track, index) => ({
    ...track,
    src: relative(workspaceRoot, audioSources[index] ?? '').replaceAll(
      '\\',
      '/',
    ),
  }));
  return {
    ...payload,
    storyboard: {
      ...payload.storyboard,
      narration: { mode: narration.mode, tracks },
    },
  };
}

export const videoStoryboardSourceAdapter: SourceAdapter = {
  sourceType: 'video-storyboard',
  sourceArgument: 'file',
  artifactTypeIds: ['video'],
  async load(ref: SourceRef, context: AdapterContext) {
    if (ref.kind !== 'video-storyboard') {
      throw new ArtifactError(
        `source adapter video-storyboard requires a source ref of kind video-storyboard, got ${ref.kind}`,
      );
    }
    const documentPath = resolve(context.workspaceRoot, ref.path);
    let raw: string;
    try {
      raw = readFileSync(documentPath, 'utf8');
    } catch (error) {
      throw new ArtifactError(
        `cannot read video storyboard document ${documentPath}: ${errorMessage(error)}`,
      );
    }
    const findings: Finding[] = [];
    const failWith = (payload: unknown): AdapterOutput => ({
      payload,
      fingerprint: fingerprint(payload),
      provenance: { sourceType: 'video-storyboard', ref },
      findings,
    });
    let document: unknown;
    try {
      document = JSON.parse(raw);
    } catch (error) {
      findings.push(
        finding(
          STORYBOARD_REF_INVALID,
          'document',
          `storyboard document is not valid JSON: ${errorMessage(error)}`,
        ),
      );
      return failWith({});
    }
    const refFindings: Finding[] = [];
    document = resolvePayloadRefs(
      document,
      resolve(documentPath, '..'),
      context.workspaceRoot,
      refFindings,
    );
    findings.push(...refFindings);
    if (refFindings.some((entry) => entry.severity === 'error')) {
      return failWith({});
    }
    let payload;
    try {
      payload = parseVideoPayload(document);
    } catch (error) {
      findings.push(
        finding(
          STORYBOARD_REF_INVALID,
          'document',
          error instanceof Error ? error.message : String(error),
        ),
      );
      return failWith({});
    }
    if (!isStoryboardPayload(payload)) {
      findings.push(
        finding(
          STORYBOARD_REF_INVALID,
          'document',
          'a video-storyboard source requires the storyboard payload variant; use the video-project source for sourceDir payloads',
        ),
      );
      return failWith({});
    }
    if (!STORYBOARD_FPS_VALUES.includes(payload.fps)) {
      findings.push(
        finding(
          STORYBOARD_INVALID,
          'fps',
          `fps must be one of ${STORYBOARD_FPS_VALUES.join(', ')} for frame-integer storyboard timelines`,
        ),
      );
      return failWith({});
    }
    const documentDir = resolve(documentPath, '..');
    const audio = await resolveAudioSources(
      payload,
      documentDir,
      context.workspaceRoot,
      findings,
    );
    findings.push(
      ...validateStoryboard(payload.storyboard, payload.fps, audio.facts),
    );
    const dataUrlScan = findExternalUrls(raw);
    if (dataUrlScan.length > 0) {
      findings.push({
        code: STORYBOARD_REF_INVALID,
        severity: 'error',
        path: 'document',
        message: `storyboard document references external URL ${dataUrlScan[0]}`,
      });
    }
    if (findings.some((entry) => entry.severity === 'error')) {
      return failWith({});
    }
    const slots = sceneSlots(payload.storyboard.scenes, payload.fps);
    const duration_s = secondsFor(totalSceneFrames(slots), payload.fps);
    const normalized = normalizedStoryboard(
      { ...payload, duration_s },
      audio.resolved,
      context.workspaceRoot,
    );
    return {
      payload: {
        schema_version: SUPPORTED_SCHEMA_VERSION,
        artifact_type: videoArtifactType.typeId,
        payload: normalized,
      },
      fingerprint: fingerprint({ payload: normalized, audio: audio.facts }),
      provenance: { sourceType: 'video-storyboard', ref },
      findings,
    };
  },
};
