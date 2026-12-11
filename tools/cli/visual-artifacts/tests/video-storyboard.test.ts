import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { run } from '@workspace/process';

import { isPlainObject } from '../src/domain/canonical';
import { build } from '../src/domain/build';
import {
  registerArtifactType,
  registerRenderer,
  registerSourceAdapter,
  registerValidator,
} from '../src/domain/registry';
import { sidecarPathFor } from '../src/domain/sidecar';
import type { AdapterContext } from '../src/domain/types';
import { videoArtifactType } from '../src/domain/types/video';
import { videoMp4Renderer } from '../src/renderers/video-mp4';
import { videoStoryboardSourceAdapter } from '../src/sources/video-storyboard';
import {
  envFlag,
  hyperframesSpawnArgv,
  staticFfprobePath,
} from '../src/video-hyperframes';
import { videoMp4OutputValidator } from '../src/validators/video-mp4';

const BROWSER_ENSURE_TIMEOUT_MS = 300_000;
const parents: string[] = [];

registerArtifactType(videoArtifactType);
registerSourceAdapter(videoStoryboardSourceAdapter);
registerRenderer(videoMp4Renderer);
registerValidator(videoMp4OutputValidator);

function fixtureDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'visual-artifacts-storyboard-int-'));
  parents.push(dir);
  return dir;
}

function writeWav(path: string, seconds: number): void {
  const sampleRate = 8000;
  const samples = Math.round(sampleRate * seconds);
  const dataBytes = samples * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataBytes, 40);
  writeFileSync(path, buffer);
}

const storyboardDocument = {
  title: 'Story intro',
  compositionId: 'story-intro',
  duration_s: 4,
  width: 640,
  height: 360,
  fps: 30,
  storyboard: {
    scenes: [
      {
        template: 'title',
        duration_s: 2,
        data: {
          kicker: 'Visual Artifacts',
          title: 'Storyboard to MP4',
          subtitle: 'compiled scenes, one artifact',
        },
      },
      {
        template: 'diagram',
        duration_s: 2,
        data: {
          payload: {
            title: 'Modules',
            nodes: [
              { id: 'web', label: 'webapp', kind: 'app', group: 'apps' },
              { id: 'lib', label: 'foundation', kind: 'lib', group: 'libs' },
            ],
            edges: [
              { from: 'web', to: 'lib', kind: 'static', variant: 'emphasis' },
            ],
            layout: {
              algorithm: 'elk-layered',
              options: { 'elk.direction': 'RIGHT' },
            },
          },
          focus: ['lib'],
        },
      },
    ],
    captions: [
      { scene: 0, text: 'A two-scene storyboard' },
      { scene: 1, text: 'Diagram of the modules' },
    ],
    narration: {
      mode: 'audio-files',
      tracks: [{ scene: 1, src: 'narration.wav', volume: 1, fade_in_s: 0.1 }],
    },
  },
};

function writeFixture(): string {
  const dir = fixtureDir();
  writeFileSync(
    join(dir, 'story.storyboard.json'),
    JSON.stringify(storyboardDocument),
  );
  writeWav(join(dir, 'narration.wav'), 1.5);
  return dir;
}

function probeVideo(file: string): unknown {
  const ffprobeBin = staticFfprobePath();
  if (ffprobeBin === undefined) {
    throw new Error('ffprobe-static did not resolve');
  }
  const result = spawnSync(
    ffprobeBin,
    [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      file,
    ],
    { encoding: 'utf8', timeout: 60_000 },
  );
  if (result.status !== 0) {
    throw new Error(`ffprobe failed with exit code ${result.status}`);
  }
  return JSON.parse(result.stdout);
}

function objectField(value: unknown, key: string): Record<string, unknown> {
  if (!isPlainObject(value)) {
    throw new Error(`expected an object, got ${typeof value}`);
  }
  const field = value[key];
  if (!isPlainObject(field)) {
    throw new Error(`expected "${key}" to be an object`);
  }
  return field;
}

function arrayField(value: unknown, key: string): readonly unknown[] {
  if (!isPlainObject(value)) {
    throw new Error(`expected an object, got ${typeof value}`);
  }
  const field = value[key];
  if (!Array.isArray(field)) {
    throw new Error(`expected "${key}" to be an array`);
  }
  return field;
}

function videoFingerprint(probe: unknown): unknown {
  const format = objectField(probe, 'format');
  const streams = arrayField(probe, 'streams').filter(isPlainObject);
  return {
    duration_ms: Math.round(Number(format.duration) * 1000),
    streams: streams.map((stream) => ({
      codec: stream.codec_name,
      kind: stream.codec_type,
      width: stream.width,
      height: stream.height,
      frame_rate: stream.r_frame_rate,
      frames: stream.nb_frames,
    })),
  };
}

function treeHash(dir: string): string {
  const hash = createHash('sha256');
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (!entry.isFile()) {
      continue;
    }
    hash.update(entry.name);
    hash.update(readFileSync(join(dir, entry.name)));
  }
  return hash.digest('hex');
}

async function buildStoryboard(workspaceRoot: string, outputPath: string) {
  const context: AdapterContext = { workspaceRoot, log: () => undefined };
  return build({
    sourceRef: { kind: 'video-storyboard', path: 'story.storyboard.json' },
    outputPath,
    formatId: 'mp4',
    createdAtIso: '2026-12-10T00:00:00.000Z',
    context,
  });
}

interface SharedBuild {
  workspaceRoot: string;
  sourceTreeHash: string;
  outputPath: string;
  summary: Awaited<ReturnType<typeof buildStoryboard>>;
}

let sharedBuild: SharedBuild;

beforeAll(async () => {
  const result = await run(hyperframesSpawnArgv(['browser', 'ensure']), {
    timeoutMs: BROWSER_ENSURE_TIMEOUT_MS,
  });
  if (
    result.timedOut ||
    result.spawnError !== undefined ||
    result.status !== 0
  ) {
    const detail =
      result.spawnError?.message ??
      (result.timedOut ? 'timed out' : `exit code ${result.status}`);
    throw new Error(
      `could not provision the hyperframes render browser ('hyperframes browser ensure' ${detail}); run 'pnpm exec hyperframes browser ensure' once manually and check HYPERFRAMES_CACHE_DIR permissions (the cache directory must not be group-writable)`,
    );
  }
  const workspaceRoot = writeFixture();
  const sourceTreeHash = treeHash(workspaceRoot);
  const outputPath = join(workspaceRoot, 'out', 'story.mp4');
  const summary = await buildStoryboard(workspaceRoot, outputPath);
  sharedBuild = { workspaceRoot, sourceTreeHash, outputPath, summary };
}, BROWSER_ENSURE_TIMEOUT_MS + 240_000);

afterAll(() => {
  for (const parent of parents) {
    rmSync(parent, { recursive: true, force: true });
  }
});

describe('storyboard video build', () => {
  it('compiles a two-scene storyboard into a validated mp4 with captions and narration audio', () => {
    const { workspaceRoot, sourceTreeHash, outputPath, summary } = sharedBuild;

    expect(summary.written).toBe(true);
    expect(summary.findings).toEqual([]);
    expect(treeHash(workspaceRoot)).toBe(sourceTreeHash);

    const bytes = readFileSync(outputPath);
    expect(bytes.subarray(4, 8).toString('ascii')).toBe('ftyp');
    const probe = probeVideo(outputPath);
    const format = objectField(probe, 'format');
    expect(Number(format.duration)).toBeCloseTo(4, 1);
    const streams = arrayField(probe, 'streams');
    const video = streams.find(
      (stream) => isPlainObject(stream) && stream.codec_type === 'video',
    );
    const audio = streams.find(
      (stream) => isPlainObject(stream) && stream.codec_type === 'audio',
    );
    expect(video).toMatchObject({
      codec_name: 'h264',
      width: 640,
      height: 360,
      r_frame_rate: '30/1',
    });
    expect(audio).toBeDefined();

    const sidecar: unknown = JSON.parse(
      readFileSync(sidecarPathFor(outputPath), 'utf8'),
    );
    expect(objectField(sidecar, 'render')).toEqual({
      engine: 'hyperframes',
      engine_version: '0.10.25',
      format_id: 'mp4',
      fps: 30,
      width: 640,
      height: 360,
      duration_s: 4,
      composition_id: 'story-intro',
    });
    expect(sidecar).toMatchObject({
      formats: [
        {
          format_id: 'mp4',
          validated: true,
          findings_summary: { errors: 0, warnings: 0 },
        },
      ],
    });
  }, 240_000);

  it.skipIf(envFlag('VA_VIDEO_DOCKER'))(
    'renders the same stream signature across two local builds of the same storyboard',
    async () => {
      const firstPath = sharedBuild.outputPath;
      const secondRoot = writeFixture();
      const secondPath = join(secondRoot, 'second.mp4');
      await buildStoryboard(secondRoot, secondPath);
      expect(videoFingerprint(probeVideo(secondPath))).toEqual(
        videoFingerprint(probeVideo(firstPath)),
      );
    },
    240_000,
  );

  it.skipIf(!envFlag('VA_VIDEO_DOCKER'))(
    'produces byte-identical mp4 output across two docker builds of the same storyboard',
    async () => {
      const firstRoot = writeFixture();
      const secondRoot = writeFixture();
      const firstPath = join(firstRoot, 'first.mp4');
      const secondPath = join(secondRoot, 'second.mp4');
      await buildStoryboard(firstRoot, firstPath);
      await buildStoryboard(secondRoot, secondPath);
      expect(readFileSync(secondPath).equals(readFileSync(firstPath))).toBe(
        true,
      );
    },
    240_000,
  );

  it('refuses to build and writes nothing when the storyboard is invalid', async () => {
    const workspaceRoot = fixtureDir();
    writeFileSync(
      join(workspaceRoot, 'story.storyboard.json'),
      JSON.stringify({
        ...storyboardDocument,
        storyboard: {
          scenes: [
            {
              template: 'title',
              duration_s: 2,
              data: { title: 'See https://cdn.example/x.png' },
            },
          ],
        },
      }),
    );
    const outputPath = join(workspaceRoot, 'invalid.mp4');
    const summary = await buildStoryboard(workspaceRoot, outputPath);
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toContain(
      'VA-STORYBOARD-INVALID',
    );
    expect(existsSync(outputPath)).toBe(false);
    expect(existsSync(sidecarPathFor(outputPath))).toBe(false);
  }, 120_000);
});
