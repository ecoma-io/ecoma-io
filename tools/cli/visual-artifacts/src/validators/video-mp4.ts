import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { errorMessage } from '@workspace/process';

import { isPlainObject } from '../domain/canonical';
import { VIDEO_OUTPUT_INVALID } from '../domain/codes';
import { ArtifactError } from '../domain/errors';
import type { Finding, OutputValidator, RenderedOutput } from '../domain/types';
import { parseRenderPatch } from '../domain/types/video';
import {
  VIDEO_FFPROBE_MAX_BUFFER_BYTES,
  allowlistedEnv,
  createRegisteredTempDir,
  releaseTempDir,
} from '../video-process';
import { staticFfprobePath } from '../video-hyperframes';

export const VIDEO_FFPROBE_TIMEOUT_MS = 60_000;
const FPS_EPSILON = 1e-6;
const DURATION_TOLERANCE_S = 0.1;

export interface VideoProbe {
  readonly codecName: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly durationS: number;
}

export interface VideoStream {
  readonly codecName: string;
  readonly width: number;
  readonly height: number;
  readonly frameRate: string;
}

function videoStreamOf(value: unknown): VideoStream | undefined {
  if (!isPlainObject(value) || !Array.isArray(value.streams)) {
    return undefined;
  }
  for (const stream of value.streams) {
    if (!isPlainObject(stream) || stream.codec_type !== 'video') {
      continue;
    }
    const codecName = stream.codec_name;
    const width = stream.width;
    const height = stream.height;
    const frameRate = stream.r_frame_rate;
    if (
      typeof codecName === 'string' &&
      typeof width === 'number' &&
      typeof height === 'number' &&
      typeof frameRate === 'string'
    ) {
      return { codecName, width, height, frameRate };
    }
  }
  return undefined;
}

function frameRateToFps(raw: string): number | undefined {
  const match = /^(\d+)\/(\d+)$/.exec(raw);
  if (match === null) {
    return undefined;
  }
  const numerator = Number.parseInt(match[1] ?? '', 10);
  const denominator = Number.parseInt(match[2] ?? '', 10);
  if (denominator <= 0 || numerator <= 0) {
    return undefined;
  }
  const fps = numerator / denominator;
  return Number.isFinite(fps) && fps > 0 ? fps : undefined;
}

function durationSOf(value: unknown): number | undefined {
  if (!isPlainObject(value)) {
    return undefined;
  }
  const format = value.format;
  if (!isPlainObject(format) || typeof format.duration !== 'string') {
    return undefined;
  }
  const parsed = Number.parseFloat(format.duration);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export function parseProbe(value: unknown): VideoProbe | undefined {
  const stream = videoStreamOf(value);
  if (stream === undefined) {
    return undefined;
  }
  const fps = frameRateToFps(stream.frameRate);
  const durationS = durationSOf(value);
  if (fps === undefined || durationS === undefined) {
    return undefined;
  }
  return {
    codecName: stream.codecName,
    width: stream.width,
    height: stream.height,
    fps,
    durationS,
  };
}

function finding(message: string): Finding {
  return { code: VIDEO_OUTPUT_INVALID, severity: 'error', message };
}

export function probeFindings(
  probe: VideoProbe | undefined,
  expected: { fps: number; width: number; height: number; duration_s: number },
): Finding[] {
  if (probe === undefined) {
    return [
      finding(
        'video output could not be probed for container facts (codec, dimensions, fps, duration)',
      ),
    ];
  }
  const findings: Finding[] = [];
  if (Math.abs(probe.durationS - expected.duration_s) > DURATION_TOLERANCE_S) {
    findings.push(
      finding(
        `video duration ${probe.durationS}s differs from the expected ${expected.duration_s}s by more than ${DURATION_TOLERANCE_S}s`,
      ),
    );
  }
  if (probe.width !== expected.width) {
    findings.push(
      finding(
        `video width ${probe.width} does not match the expected ${expected.width}`,
      ),
    );
  }
  if (probe.height !== expected.height) {
    findings.push(
      finding(
        `video height ${probe.height} does not match the expected ${expected.height}`,
      ),
    );
  }
  if (Math.abs(probe.fps - expected.fps) > FPS_EPSILON) {
    findings.push(
      finding(
        `video fps ${probe.fps} does not match the expected ${expected.fps}`,
      ),
    );
  }
  if (probe.codecName !== 'h264') {
    findings.push(finding(`video codec ${probe.codecName} is not h264`));
  }
  return findings;
}

function truncated(value: string): string {
  return value.length > 400 ? `${value.slice(0, 400)}…` : value;
}

function unprobeable(reason: string): Finding[] {
  return [finding(`video output could not be probed with ffprobe (${reason})`)];
}

export function runFfprobe(argv: readonly string[], file: string): unknown {
  const ffprobeBin = staticFfprobePath();
  if (ffprobeBin === undefined) {
    throw new ArtifactError(
      'ffprobe-static did not resolve; run pnpm install so the video validator can probe mp4 outputs',
    );
  }
  const probe = spawnSync(ffprobeBin, [...argv, file], {
    timeout: VIDEO_FFPROBE_TIMEOUT_MS,
    maxBuffer: VIDEO_FFPROBE_MAX_BUFFER_BYTES,
    env: allowlistedEnv(),
    encoding: 'utf8',
  });
  if (probe.error !== undefined) {
    throw new ArtifactError(
      `cannot run ffprobe to validate the video output: ${errorMessage(probe.error)}`,
    );
  }
  if (probe.status !== 0) {
    const stderr = probe.stderr.trim();
    throw new ArtifactError(
      probe.signal !== null
        ? `ffprobe timed out after ${VIDEO_FFPROBE_TIMEOUT_MS} ms`
        : stderr === ''
          ? `ffprobe exited with code ${probe.status ?? 'null'}`
          : `ffprobe exited with code ${probe.status}: ${truncated(stderr)}`,
    );
  }
  try {
    return JSON.parse(probe.stdout);
  } catch {
    throw new ArtifactError('ffprobe did not output valid JSON');
  }
}

export const VIDEO_PACKET_COUNT_TOLERANCE = 2;

export function packetCountOf(value: unknown): number | undefined {
  if (!isPlainObject(value) || !Array.isArray(value.streams)) {
    return undefined;
  }
  for (const stream of value.streams) {
    if (!isPlainObject(stream) || stream.codec_type !== 'video') {
      continue;
    }
    const count: unknown = stream.nb_read_packets;
    const parsed =
      typeof count === 'number'
        ? count
        : typeof count === 'string'
          ? Number.parseInt(count, 10)
          : Number.NaN;
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
  }
  return undefined;
}

export function packetCountFindings(
  count: number | undefined,
  expected: { fps: number; duration_s: number },
): Finding[] {
  if (count === undefined) {
    return [finding('video packet count could not be read from the mp4')];
  }
  if (count === 0) {
    return [finding('video output carries no video packets')];
  }
  const expectedPackets = Math.round(expected.duration_s * expected.fps);
  if (
    Math.abs(count - expectedPackets) >
    Math.max(VIDEO_PACKET_COUNT_TOLERANCE, Math.round(expectedPackets * 0.02))
  ) {
    return [
      finding(
        `video carries ${count} video packets but the render target is ${expectedPackets} (${expected.duration_s}s at ${expected.fps}fps)`,
      ),
    ];
  }
  return [];
}

export const videoMp4OutputValidator: OutputValidator = {
  formatId: 'mp4',
  validate(output: RenderedOutput, _expectedMetadata): Finding[] {
    const expected = parseRenderPatch(output.sidecarPatch);
    if (expected === undefined) {
      return [
        finding(
          'the renderer did not produce a complete render sidecar patch to compare the video output against',
        ),
      ];
    }
    const tempDir = createRegisteredTempDir('visual-artifacts-video-probe-');
    const probeFile = join(tempDir, 'artifact.mp4');
    try {
      writeFileSync(probeFile, output.bytes);
      let parsed: unknown;
      let packetCount: number | undefined;
      try {
        parsed = runFfprobe(
          [
            '-v',
            'error',
            '-print_format',
            'json',
            '-show_format',
            '-show_streams',
          ],
          probeFile,
        );
        packetCount = packetCountOf(
          runFfprobe(
            [
              '-v',
              'error',
              '-select_streams',
              'v:0',
              '-count_packets',
              '-print_format',
              'json',
              '-show_entries',
              'stream=codec_type,nb_read_packets',
            ],
            probeFile,
          ),
        );
      } catch (error) {
        return unprobeable(errorMessage(error));
      }
      return [
        ...probeFindings(parseProbe(parsed), expected),
        ...packetCountFindings(packetCount, expected),
      ];
    } finally {
      releaseTempDir(tempDir);
    }
  },
};
