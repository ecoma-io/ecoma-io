import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { run } from '@workspace/process';

import { isPlainObject } from '../src/domain/canonical';
import { build } from '../src/domain/build';
import { ArtifactError } from '../src/domain/errors';
import {
  registerArtifactType,
  registerRenderer,
  registerSourceAdapter,
  registerValidator,
} from '../src/domain/registry';
import { sidecarPathFor } from '../src/domain/sidecar';
import type { AdapterContext, EmbeddedMetadata } from '../src/domain/types';
import { videoArtifactType } from '../src/domain/types/video';
import { videoMp4Renderer } from '../src/renderers/video-mp4';
import { videoProjectSourceAdapter } from '../src/sources/video-project';
import {
  hyperframesSpawnArgv,
  staticFfprobePath,
} from '../src/video-hyperframes';
import { videoMp4OutputValidator } from '../src/validators/video-mp4';

const FIXTURE_DIR = resolve(import.meta.dirname, '.fixtures/video-mini');
const OUT_DIR = mkdtempSync(join(tmpdir(), 'visual-artifacts-video-out-'));
const BROWSER_ENSURE_TIMEOUT_MS = 300_000;

registerArtifactType(videoArtifactType);
registerSourceAdapter(videoProjectSourceAdapter);
registerRenderer(videoMp4Renderer);
registerValidator(videoMp4OutputValidator);

const tempProjectParents: string[] = [];

function copyFixture(): string {
  const parent = mkdtempSync(join(tmpdir(), 'visual-artifacts-video-test-'));
  tempProjectParents.push(parent);
  const projectCopy = join(parent, 'video-mini');
  cpSync(FIXTURE_DIR, projectCopy, { recursive: true });
  return projectCopy;
}

async function ensureRenderBrowser(): Promise<void> {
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
}

beforeAll(async () => {
  await ensureRenderBrowser();
}, BROWSER_ENSURE_TIMEOUT_MS);

function contentFingerprintsOf(dir: string): Record<string, string> {
  const entries: Record<string, string> = {};
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else if (entry.isFile()) {
        entries[relative(dir, path)] = createHash('sha256')
          .update(readFileSync(path))
          .digest('hex');
      }
    }
  };
  walk(dir);
  return entries;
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

const context: AdapterContext = {
  workspaceRoot: process.cwd(),
  log: () => undefined,
};

function renderContext() {
  return {
    artifactType: 'video',
    artifactTitle: 'video-mini',
    schemaVersion: 1,
    payloadSchemaVersion: 1,
    generatorVersion: '0.1.0',
  };
}

function miniDescriptor(sourceDir: string) {
  return {
    title: 'video-mini',
    compositionId: 'mini',
    duration_s: 1,
    width: 320,
    height: 240,
    fps: 30,
    sourceDir,
  };
}

async function buildVideo(projectDir: string, outputPath: string) {
  return build({
    sourceRef: { kind: 'video-project', path: projectDir },
    outputPath,
    formatId: 'mp4',
    createdAtIso: '2026-12-09T00:00:00.000Z',
    context,
  });
}

afterAll(() => {
  for (const parent of tempProjectParents) {
    rmSync(parent, { recursive: true, force: true });
  }
  rmSync(OUT_DIR, { recursive: true, force: true });
});

describe('video build', () => {
  it('renders the mini fixture into a real mp4 and leaves the source project untouched', async () => {
    const projectDir = copyFixture();
    const before = contentFingerprintsOf(projectDir);
    const outputPath = join(OUT_DIR, 'artifact.mp4');
    const summary = await buildVideo(projectDir, outputPath);
    expect(summary.written).toBe(true);
    expect(summary.findings).toEqual([]);
    expect(existsSync(outputPath)).toBe(true);
    expect(contentFingerprintsOf(projectDir)).toEqual(before);

    const bytes = readFileSync(outputPath);
    expect(bytes.subarray(4, 8).toString('ascii')).toBe('ftyp');

    const probe = objectField(probeVideo(outputPath), 'format');
    expect(Number(probe.duration)).toBeCloseTo(1, 5);
    const stream = arrayField(probeVideo(outputPath), 'streams')[0];
    expect(stream).toMatchObject({
      codec_name: 'h264',
      width: 320,
      height: 240,
      r_frame_rate: '30/1',
    });

    const sidecarRaw: unknown = JSON.parse(
      readFileSync(sidecarPathFor(outputPath), 'utf8'),
    );
    expect(objectField(sidecarRaw, 'render')).toEqual({
      engine: 'hyperframes',
      engine_version: '0.10.25',
      format_id: 'mp4',
      fps: 30,
      width: 320,
      height: 240,
      duration_s: 1,
      composition_id: 'mini',
    });
    expect(sidecarRaw).toMatchObject({
      formats: [
        {
          format_id: 'mp4',
          validated: true,
          findings_summary: { errors: 0, warnings: 0 },
        },
      ],
    });
  }, 120_000);

  it('produces byte-identical mp4 output across two builds of the same project', async () => {
    const firstDir = copyFixture();
    const secondDir = copyFixture();
    const firstPath = join(OUT_DIR, 'first.mp4');
    const secondPath = join(OUT_DIR, 'second.mp4');
    await buildVideo(firstDir, firstPath);
    await buildVideo(secondDir, secondPath);
    expect(readFileSync(secondPath).equals(readFileSync(firstPath))).toBe(true);
  }, 120_000);

  it('reports VA-VIDEO-CHECK-FAILED and writes nothing for a clip with a negative duration', async () => {
    const projectDir = copyFixture();
    const indexHtmlPath = join(projectDir, 'index.html');
    const indexHtml = readFileSync(indexHtmlPath, 'utf8');
    writeFileSync(
      indexHtmlPath,
      indexHtml.replace(
        'data-duration="1" data-track-index="0"',
        'data-duration="-1" data-track-index="0"',
      ),
    );
    const outputPath = join(OUT_DIR, 'broken.mp4');
    const summary = await buildVideo(projectDir, outputPath);
    expect(summary.written).toBe(false);
    expect(summary.findings).toHaveLength(1);
    expect(summary.findings[0]).toMatchObject({
      code: 'VA-VIDEO-CHECK-FAILED',
      severity: 'error',
    });
    expect(summary.findings[0]?.message).toContain('hyperframes check failed');
    expect(existsSync(outputPath)).toBe(false);
    expect(existsSync(sidecarPathFor(outputPath))).toBe(false);
  }, 120_000);

  it('reports VA-VIDEO-SOURCE-MISSING when index.html declares zero root compositions', async () => {
    const projectDir = copyFixture();
    const indexHtmlPath = join(projectDir, 'index.html');
    writeFileSync(
      indexHtmlPath,
      readFileSync(indexHtmlPath, 'utf8').replace(
        ' data-composition-id="mini"',
        '',
      ),
    );
    const outputPath = join(OUT_DIR, 'zero-roots.mp4');
    const summary = await buildVideo(projectDir, outputPath);
    expect(summary.written).toBe(false);
    expect(summary.findings).toHaveLength(1);
    expect(summary.findings[0]).toMatchObject({
      code: 'VA-VIDEO-SOURCE-MISSING',
      severity: 'error',
    });
    expect(summary.findings[0]?.message).toContain('found 0');
    expect(existsSync(outputPath)).toBe(false);
    expect(existsSync(sidecarPathFor(outputPath))).toBe(false);
  }, 120_000);

  it('reports VA-VIDEO-SOURCE-MISSING when index.html declares two root compositions', async () => {
    const projectDir = copyFixture();
    const indexHtmlPath = join(projectDir, 'index.html');
    const indexHtml = readFileSync(indexHtmlPath, 'utf8');
    const secondRoot = `<div id="root2" data-composition-id="mini2" data-start="0" data-duration="1" data-width="320" data-height="240" data-no-timeline></div>`;
    writeFileSync(
      indexHtmlPath,
      indexHtml.replace('</body>', `${secondRoot}</body>`),
    );
    const outputPath = join(OUT_DIR, 'two-roots.mp4');
    const summary = await buildVideo(projectDir, outputPath);
    expect(summary.written).toBe(false);
    expect(summary.findings).toHaveLength(1);
    expect(summary.findings[0]).toMatchObject({
      code: 'VA-VIDEO-SOURCE-MISSING',
      severity: 'error',
    });
    expect(summary.findings[0]?.message).toContain('found 2');
    expect(existsSync(outputPath)).toBe(false);
  }, 120_000);

  it('fails the render with an ArtifactError when the hyperframes binary fails', async () => {
    const projectDir = copyFixture();
    const fakeBinDir = mkdtempSync(
      join(tmpdir(), 'visual-artifacts-fake-bin-'),
    );
    const fakeBin = join(fakeBinDir, 'hyperframes-fake');
    writeFileSync(fakeBin, '#!/bin/sh\nexit 3\n');
    chmodSync(fakeBin, 0o755);
    const previousBin = process.env.VA_HYPERFRAMES_BIN;
    process.env.VA_HYPERFRAMES_BIN = fakeBin;
    try {
      await expect(
        videoMp4Renderer.render(miniDescriptor(projectDir), renderContext()),
      ).rejects.toThrow(ArtifactError);
      await expect(
        videoMp4Renderer.render(miniDescriptor(projectDir), renderContext()),
      ).rejects.toThrow(/video render failed/);
    } finally {
      if (previousBin === undefined) {
        delete process.env.VA_HYPERFRAMES_BIN;
      } else {
        process.env.VA_HYPERFRAMES_BIN = previousBin;
      }
      rmSync(fakeBinDir, { recursive: true, force: true });
    }
  }, 120_000);

  it('reports VA-VIDEO-SOURCE-MISSING when the hyperframes info subprocess fails', async () => {
    const projectDir = copyFixture();
    const fakeBinDir = mkdtempSync(
      join(tmpdir(), 'visual-artifacts-fake-bin-'),
    );
    const fakeBin = join(fakeBinDir, 'hyperframes-fake');
    writeFileSync(fakeBin, '#!/bin/sh\nexit 3\n');
    chmodSync(fakeBin, 0o755);
    const previousBin = process.env.VA_HYPERFRAMES_BIN;
    process.env.VA_HYPERFRAMES_BIN = fakeBin;
    try {
      const outputPath = join(OUT_DIR, 'info-failed.mp4');
      const summary = await buildVideo(projectDir, outputPath);
      expect(summary.written).toBe(false);
      expect(summary.findings).toHaveLength(1);
      expect(summary.findings[0]).toMatchObject({
        code: 'VA-VIDEO-SOURCE-MISSING',
        severity: 'error',
      });
      expect(summary.findings[0]?.message).toContain(
        'hyperframes info failed: exit code 3',
      );
      expect(existsSync(outputPath)).toBe(false);
    } finally {
      if (previousBin === undefined) {
        delete process.env.VA_HYPERFRAMES_BIN;
      } else {
        process.env.VA_HYPERFRAMES_BIN = previousBin;
      }
      rmSync(fakeBinDir, { recursive: true, force: true });
    }
  }, 120_000);

  it('times out the info subprocess under VA_VIDEO_CHECK_TIMEOUT_MS and reports VA-VIDEO-SOURCE-MISSING', async () => {
    const projectDir = copyFixture();
    const fakeBinDir = mkdtempSync(
      join(tmpdir(), 'visual-artifacts-fake-bin-'),
    );
    const fakeBin = join(fakeBinDir, 'hyperframes-slow');
    writeFileSync(fakeBin, '#!/bin/sh\nsleep 5\n');
    chmodSync(fakeBin, 0o755);
    const previousBin = process.env.VA_HYPERFRAMES_BIN;
    const previousTimeout = process.env.VA_VIDEO_CHECK_TIMEOUT_MS;
    process.env.VA_HYPERFRAMES_BIN = fakeBin;
    process.env.VA_VIDEO_CHECK_TIMEOUT_MS = '1';
    try {
      const outputPath = join(OUT_DIR, 'info-timeout.mp4');
      const summary = await buildVideo(projectDir, outputPath);
      expect(summary.written).toBe(false);
      expect(summary.findings).toHaveLength(1);
      expect(summary.findings[0]).toMatchObject({
        code: 'VA-VIDEO-SOURCE-MISSING',
        severity: 'error',
      });
      expect(summary.findings[0]?.message).toContain('command timed out');
      expect(existsSync(outputPath)).toBe(false);
    } finally {
      if (previousBin === undefined) {
        delete process.env.VA_HYPERFRAMES_BIN;
      } else {
        process.env.VA_HYPERFRAMES_BIN = previousBin;
      }
      if (previousTimeout === undefined) {
        delete process.env.VA_VIDEO_CHECK_TIMEOUT_MS;
      } else {
        process.env.VA_VIDEO_CHECK_TIMEOUT_MS = previousTimeout;
      }
      rmSync(fakeBinDir, { recursive: true, force: true });
    }
  }, 120_000);

  it('reports VA-VIDEO-OUTPUT-INVALID when the render patch disagrees with the mp4 bytes', async () => {
    const projectDir = copyFixture();
    const outputPath = join(OUT_DIR, 'tampered.mp4');
    await buildVideo(projectDir, outputPath);
    const bytes = readFileSync(outputPath);
    const renderBlock = {
      engine: 'hyperframes',
      engine_version: '0.10.25',
      format_id: 'mp4',
      fps: 30,
      width: 320,
      height: 240,
      duration_s: 1,
      composition_id: 'mini',
    };
    const expectedMetadata: EmbeddedMetadata = {
      schema_version: 1,
      artifact_type: 'video',
      generator: 'visual-artifacts',
      generator_version: '0.1.0',
      payload_schema_version: 1,
    };
    const honest = videoMp4OutputValidator.validate(
      { formatId: 'mp4', bytes, sidecarPatch: { render: renderBlock } },
      expectedMetadata,
    );
    expect(honest).toEqual([]);
    const tamperedWidth = videoMp4OutputValidator.validate(
      {
        formatId: 'mp4',
        bytes,
        sidecarPatch: { render: { ...renderBlock, width: 640 } },
      },
      expectedMetadata,
    );
    expect(tamperedWidth).toHaveLength(1);
    expect(tamperedWidth[0]).toMatchObject({
      code: 'VA-VIDEO-OUTPUT-INVALID',
      severity: 'error',
    });
    const tamperedDuration = videoMp4OutputValidator.validate(
      {
        formatId: 'mp4',
        bytes,
        sidecarPatch: { render: { ...renderBlock, duration_s: 5 } },
      },
      expectedMetadata,
    );
    expect(tamperedDuration).toHaveLength(1);
    const missingRender = videoMp4OutputValidator.validate(
      { formatId: 'mp4', bytes, sidecarPatch: {} },
      expectedMetadata,
    );
    expect(missingRender).toHaveLength(1);
    expect(missingRender[0]?.code).toBe('VA-VIDEO-OUTPUT-INVALID');
  }, 120_000);
});
