import { spawn, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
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
import { inlineSourceAdapter } from '../src/sources/inline';
import { videoProjectSourceAdapter } from '../src/sources/video-project';
import {
  cleanupRegisteredTempDirs,
  createRegisteredTempDir,
  registerVideoChild,
  terminateActiveVideoChildren,
  unregisterVideoChild,
} from '../src/video-process';
import {
  collectProjectFiles,
  videoContentFingerprint,
} from '../src/video-fingerprint';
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
registerSourceAdapter(inlineSourceAdapter);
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

async function withFakeHyperframes<T>(
  script: string,
  runBody: () => Promise<T>,
): Promise<T> {
  const fakeBinDir = mkdtempSync(join(tmpdir(), 'visual-artifacts-fake-bin-'));
  const fakeBin = join(fakeBinDir, 'hyperframes-fake');
  writeFileSync(fakeBin, script);
  chmodSync(fakeBin, 0o755);
  const previousBin = process.env.VA_HYPERFRAMES_BIN;
  process.env.VA_HYPERFRAMES_BIN = fakeBin;
  try {
    return await runBody();
  } finally {
    if (previousBin === undefined) {
      delete process.env.VA_HYPERFRAMES_BIN;
    } else {
      process.env.VA_HYPERFRAMES_BIN = previousBin;
    }
    rmSync(fakeBinDir, { recursive: true, force: true });
  }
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

interface SharedRender {
  projectDir: string;
  fingerprintsBefore: Record<string, string>;
  outputPath: string;
  summary: Awaited<ReturnType<typeof buildVideo>>;
}

let sharedRender: SharedRender;

beforeAll(async () => {
  await ensureRenderBrowser();
  const projectDir = copyFixture();
  const fingerprintsBefore = contentFingerprintsOf(projectDir);
  const outputPath = join(OUT_DIR, 'artifact.mp4');
  const summary = await buildVideo(projectDir, outputPath);
  sharedRender = {
    projectDir,
    fingerprintsBefore,
    outputPath,
    summary,
  };
}, BROWSER_ENSURE_TIMEOUT_MS + 120_000);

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
    workspaceRoot: process.cwd(),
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

describe('video source gate', () => {
  it('rejects a hand-written inline payload for the video type', async () => {
    const sourcePath = join(OUT_DIR, 'video-inline.json');
    writeFileSync(
      sourcePath,
      JSON.stringify({
        schema_version: 1,
        artifact_type: 'video',
        payload: {},
      }),
    );
    const summary = await build({
      sourceRef: { kind: 'inline', path: sourcePath },
      outputPath: join(OUT_DIR, 'video-inline.mp4'),
      formatId: 'mp4',
      createdAtIso: '2026-12-09T00:00:00.000Z',
      context,
    });
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      'VA-SOURCE-TYPE-DISALLOWED',
    ]);
    expect(existsSync(join(OUT_DIR, 'video-inline.mp4'))).toBe(false);
  });
});

describe('video build', () => {
  it('renders the mini fixture into a real mp4 and leaves the source project untouched', async () => {
    const { projectDir, fingerprintsBefore, outputPath, summary } =
      sharedRender;
    expect(summary.written).toBe(true);
    expect(summary.findings).toEqual([]);
    expect(existsSync(outputPath)).toBe(true);
    expect(contentFingerprintsOf(projectDir)).toEqual(fingerprintsBefore);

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

    const firstSidecar: unknown = JSON.parse(
      readFileSync(sidecarPathFor(firstPath), 'utf8'),
    );
    const secondSidecar: unknown = JSON.parse(
      readFileSync(sidecarPathFor(secondPath), 'utf8'),
    );
    expect(objectField(firstSidecar, 'source_fingerprints')).toEqual(
      objectField(secondSidecar, 'source_fingerprints'),
    );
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
    const bytes = readFileSync(sharedRender.outputPath);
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
    expect(tamperedDuration).toHaveLength(2);
    expect(tamperedDuration[0]?.message).toContain(
      'differs from the expected 5s',
    );
    expect(tamperedDuration[1]?.message).toContain('render target is 150');
    const missingRender = videoMp4OutputValidator.validate(
      { formatId: 'mp4', bytes, sidecarPatch: {} },
      expectedMetadata,
    );
    expect(missingRender).toHaveLength(1);
    expect(missingRender[0]?.code).toBe('VA-VIDEO-OUTPUT-INVALID');
  }, 120_000);

  it('resolves the descriptor sourceDir against the render context workspaceRoot', async () => {
    const projectDir = copyFixture();
    const workspaceRoot = dirname(projectDir);
    const rendered = await videoMp4Renderer.render(
      miniDescriptor(relative(workspaceRoot, projectDir)),
      { ...renderContext(), workspaceRoot },
    );

    expect(rendered.formatId).toBe('mp4');
    expect(Buffer.from(rendered.bytes.subarray(4, 8)).toString('ascii')).toBe(
      'ftyp',
    );
  }, 120_000);
});

describe('video engine subprocess hardening', () => {
  it('fails the build with an ArtifactError when the info subprocess exceeds its output cap', async () => {
    const projectDir = copyFixture();
    await withFakeHyperframes(
      '#!/bin/sh\nhead --bytes=5000000 /dev/zero\n',
      async () => {
        const outputPath = join(OUT_DIR, 'info-overflow.mp4');
        await expect(buildVideo(projectDir, outputPath)).rejects.toThrow(
          /capture cap/,
        );
        await expect(buildVideo(projectDir, outputPath)).rejects.toThrow(
          ArtifactError,
        );
        expect(existsSync(outputPath)).toBe(false);
      },
    );
  });

  it('fails the render with an ArtifactError when the render subprocess exceeds its output cap', async () => {
    const projectDir = copyFixture();
    await withFakeHyperframes(
      '#!/bin/sh\nhead --bytes=17000000 /dev/zero\nexit 0\n',
      async () => {
        await expect(
          videoMp4Renderer.render(miniDescriptor(projectDir), renderContext()),
        ).rejects.toThrow(/capture cap/);
        await expect(
          videoMp4Renderer.render(miniDescriptor(projectDir), renderContext()),
        ).rejects.toThrow(ArtifactError);
      },
    );
  });

  it('kills a SIGTERM-ignoring render subprocess after the grace window and reports the timeout', async () => {
    const projectDir = copyFixture();
    const previousTimeout = process.env.VA_VIDEO_RENDER_TIMEOUT_MS;
    process.env.VA_VIDEO_RENDER_TIMEOUT_MS = '500';
    try {
      await withFakeHyperframes(
        '#!/bin/sh\ntrap "" TERM\nwhile true; do sleep 1; done\n',
        async () => {
          const startedAt = Date.now();
          await expect(
            videoMp4Renderer.render(
              miniDescriptor(projectDir),
              renderContext(),
            ),
          ).rejects.toThrow('command timed out after 500 ms');
          const elapsedMs = Date.now() - startedAt;
          expect(elapsedMs).toBeGreaterThan(500);
          expect(elapsedMs).toBeLessThan(60_000);
        },
      );
    } finally {
      if (previousTimeout === undefined) {
        delete process.env.VA_VIDEO_RENDER_TIMEOUT_MS;
      } else {
        process.env.VA_VIDEO_RENDER_TIMEOUT_MS = previousTimeout;
      }
    }
  }, 60_000);

  it('cleanupRegisteredTempDirs removes registered temp dirs and leaves unregistered dirs alone', () => {
    const registered = createRegisteredTempDir(
      'visual-artifacts-video-registered-',
    );
    const stray = mkdtempSync(join(tmpdir(), 'visual-artifacts-video-stray-'));
    try {
      expect(existsSync(registered)).toBe(true);
      cleanupRegisteredTempDirs();
      expect(existsSync(registered)).toBe(false);
      expect(existsSync(stray)).toBe(true);
    } finally {
      rmSync(stray, { recursive: true, force: true });
    }
  });

  it('terminateActiveVideoChildren kills a registered active child', async () => {
    const child = spawn(
      process.execPath,
      ['-e', 'setInterval(() => {}, 1000)'],
      {
        stdio: 'ignore',
      },
    );
    const pid = child.pid;
    expect(typeof pid).toBe('number');
    const exited = new Promise<void>((resolveExit) => {
      child.once('exit', () => {
        resolveExit();
      });
    });
    registerVideoChild(child);
    await terminateActiveVideoChildren(100);
    await exited;
    unregisterVideoChild(child);
    await new Promise<void>((resolveGrace) => {
      setTimeout(resolveGrace, 300);
    });

    expect(child.signalCode).toBe('SIGTERM');
    let gone = false;
    try {
      process.kill(pid as number, 0);
    } catch {
      gone = true;
    }
    expect(gone).toBe(true);
  });

  it('terminateActiveVideoChildren escalates to SIGKILL for a child that traps SIGTERM', async () => {
    const child = spawn(
      process.execPath,
      [
        '-e',
        "process.on('SIGTERM', function () {}); process.stdout.write('ready\\n'); setInterval(function () {}, 1000);",
      ],
      {
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
    const exited = new Promise<void>((resolveExit) => {
      child.once('exit', () => {
        resolveExit();
      });
    });
    await new Promise<void>((resolveReady) => {
      child.stdout.once('data', () => {
        resolveReady();
      });
    });
    registerVideoChild(child);
    const started = Date.now();
    await terminateActiveVideoChildren(200);
    await exited;
    const elapsed = Date.now() - started;

    expect(child.exitCode).toBeNull();
    expect(child.signalCode).toBe('SIGKILL');
    expect(elapsed).toBeGreaterThanOrEqual(200);
    unregisterVideoChild(child);
  });
});

describe('video external reference scan', () => {
  it('reports VA-VIDEO-EXTERNAL-REF as one warning per html file next to the underlying failure', async () => {
    const projectDir = copyFixture();
    const indexHtmlPath = join(projectDir, 'index.html');
    writeFileSync(
      indexHtmlPath,
      readFileSync(indexHtmlPath, 'utf8').replace(
        '</body>',
        '<script src="https://cdn.example/x.js"></script><img src="//img.example/p.png"></body>',
      ),
    );
    mkdirSync(join(projectDir, 'compositions'));
    writeFileSync(
      join(projectDir, 'compositions', 'second.html'),
      '<html><body><a href="http://plain.example/a">x</a></body></html>',
    );
    mkdirSync(join(projectDir, '.hyperframes'));
    writeFileSync(
      join(projectDir, '.hyperframes', 'cached.html'),
      '<html><script src="https://ignored.example/z.js"></script></html>',
    );
    await withFakeHyperframes('#!/bin/sh\nexit 3\n', async () => {
      const outputPath = join(OUT_DIR, 'external-ref.mp4');
      const summary = await buildVideo(projectDir, outputPath);

      expect(summary.written).toBe(false);
      const external = summary.findings.filter(
        (finding) => finding.code === 'VA-VIDEO-EXTERNAL-REF',
      );
      expect(external).toHaveLength(2);
      const byPath = new Map(
        external.map((finding) => [finding.path, finding]),
      );
      expect(byPath.get('index.html')).toMatchObject({ severity: 'warning' });
      expect(byPath.get('compositions/second.html')).toMatchObject({
        severity: 'warning',
      });
      expect(
        summary.findings.filter(
          (finding) => finding.code === 'VA-VIDEO-SOURCE-MISSING',
        ),
      ).toHaveLength(1);
      expect(existsSync(outputPath)).toBe(false);
    });
  });

  it('does not report VA-VIDEO-EXTERNAL-REF for a project without external references', async () => {
    const projectDir = copyFixture();
    await withFakeHyperframes('#!/bin/sh\nexit 3\n', async () => {
      const summary = await buildVideo(
        projectDir,
        join(OUT_DIR, 'external-ref-clean.mp4'),
      );

      expect(summary.findings).toHaveLength(1);
      expect(summary.findings[0]?.code).toBe('VA-VIDEO-SOURCE-MISSING');
    });
  });

  it('writes the artifact with a VA-VIDEO-EXTERNAL-REF warning when a data attribute references an external URL', async () => {
    const projectDir = copyFixture();
    const indexHtmlPath = join(projectDir, 'index.html');
    writeFileSync(
      indexHtmlPath,
      readFileSync(indexHtmlPath, 'utf8').replace(
        '</body>',
        '<div data-note="fetched from https://cdn.example/x.js"></div></body>',
      ),
    );
    const outputPath = join(OUT_DIR, 'external-ref-built.mp4');
    const summary = await buildVideo(projectDir, outputPath);

    expect(summary.written).toBe(true);
    const external = summary.findings.filter(
      (finding) => finding.code === 'VA-VIDEO-EXTERNAL-REF',
    );
    expect(external).toHaveLength(1);
    expect(external[0]).toMatchObject({
      severity: 'warning',
      path: 'index.html',
    });
    expect(existsSync(outputPath)).toBe(true);
  }, 120_000);
});

const MINI_IDENTITY = {
  title: 'video-mini',
  compositionId: 'mini',
  duration_s: 1,
  width: 320,
  height: 240,
  fps: 30,
};

const MINI_TREE: Record<string, string> = {
  'index.html':
    '<html><body><div data-composition-id="mini"></div></body></html>',
  'scene.js': 'a',
  'style.css': 'b',
  'assets/block.png': 'img',
};

function projectTree(files: Record<string, string>): string {
  const parent = mkdtempSync(join(tmpdir(), 'visual-artifacts-fp-'));
  tempProjectParents.push(parent);
  const root = join(parent, 'project');
  mkdirSync(root);
  for (const [rel, content] of Object.entries(files)) {
    const filePath = join(root, rel);
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, content);
  }

  return root;
}

function fingerprintOfTree(root: string): string {
  const walked = collectProjectFiles(root);
  expect(walked.changedDuringWalk).toBeUndefined();

  return videoContentFingerprint(MINI_IDENTITY, walked.files);
}

describe('video content fingerprint', () => {
  it('keeps the fingerprint identical when the same content lives in two different directories', () => {
    expect(fingerprintOfTree(projectTree(MINI_TREE))).toBe(
      fingerprintOfTree(projectTree(MINI_TREE)),
    );
  });

  it('changes when any project file content changes', () => {
    for (const target of ['scene.js', 'style.css', 'assets/block.png']) {
      const before = projectTree(MINI_TREE);
      const after = projectTree(MINI_TREE);
      appendFileSync(join(after, target), '-edited');
      expect(fingerprintOfTree(after)).not.toBe(fingerprintOfTree(before));
    }
  });

  it('ignores .hyperframes directories at every depth', () => {
    const plain = fingerprintOfTree(projectTree(MINI_TREE));
    const withCache = fingerprintOfTree(
      projectTree({
        ...MINI_TREE,
        '.hyperframes/cache/frame-0.bin': 'cache',
        'compositions/.hyperframes/tmp': 'temp',
      }),
    );

    expect(withCache).toBe(plain);
  });

  it('ignores file creation order and mtimes', () => {
    const first = projectTree(MINI_TREE);
    const second = projectTree({
      'assets/block.png': 'img',
      'style.css': 'b',
      'scene.js': 'a',
      'index.html':
        '<html><body><div data-composition-id="mini"></div></body></html>',
    });
    utimesSync(join(first, 'scene.js'), 1_000_000, 1_000_000);
    utimesSync(join(second, 'scene.js'), 2_000_000, 2_000_000);

    expect(fingerprintOfTree(second)).toBe(fingerprintOfTree(first));
  });

  it('hashes an out-of-root symlink as its target string and never reads the target content', () => {
    const parent = mkdtempSync(join(tmpdir(), 'visual-artifacts-fp-link-'));
    tempProjectParents.push(parent);
    const outside = join(parent, 'outside.txt');
    writeFileSync(outside, 'v1');
    const root = join(parent, 'project');
    mkdirSync(root);
    writeFileSync(join(root, 'index.html'), '<html><body></body></html>');
    symlinkSync('../outside.txt', join(root, 'link.txt'));

    const before = fingerprintOfTree(root);
    writeFileSync(outside, 'a much longer and completely different content');
    expect(fingerprintOfTree(root)).toBe(before);

    rmSync(join(root, 'link.txt'));
    symlinkSync('../elsewhere.txt', join(root, 'link.txt'));
    expect(fingerprintOfTree(root)).not.toBe(before);
  });

  it('reports the changed file instead of an inconsistent fingerprint when a file changes during the walk', () => {
    const root = projectTree(MINI_TREE);
    const walked = collectProjectFiles(root, {
      beforeFileHash: (absolutePath) => {
        if (absolutePath.endsWith('scene.js')) {
          appendFileSync(absolutePath, '-mutated-during-walk');
        }
      },
    });

    expect(walked.changedDuringWalk).toBe('scene.js');
    expect(walked.files).toEqual([]);
  });

  it('fails the build without writing when a source file cannot be read for the fingerprint copy', async () => {
    const projectDir = copyFixture();
    chmodSync(join(projectDir, 'hyperframes.json'), 0o000);
    const outputPath = join(OUT_DIR, 'source-changed.mp4');
    await expect(buildVideo(projectDir, outputPath)).rejects.toThrow(
      ArtifactError,
    );

    expect(existsSync(outputPath)).toBe(false);
    expect(existsSync(sidecarPathFor(outputPath))).toBe(false);
  });
});

describe('cli signal handling during a video build', () => {
  it('removes engine temp dirs and exits when the CLI receives SIGINT mid-render', async () => {
    const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
    const CLI_ENTRY = join(
      WORKSPACE_ROOT,
      'tools/cli/visual-artifacts/index.ts',
    );
    const TSX = join(WORKSPACE_ROOT, 'node_modules/.bin/tsx');
    const fakeBinDir = mkdtempSync(
      join(tmpdir(), 'visual-artifacts-fake-bin-'),
    );
    const fakeBin = join(fakeBinDir, 'hyperframes-fake');
    writeFileSync(
      fakeBin,
      '#!/bin/sh\n' +
        'if [ "$1" = "info" ]; then\n' +
        '  echo \'{"name":"video-mini","width":320,"height":240,"duration":1}\'\n' +
        '  exit 0\n' +
        'fi\n' +
        'if [ "$1" = "render" ]; then\n' +
        '  sleep 60\n' +
        'fi\n' +
        'exit 0\n',
    );
    chmodSync(fakeBin, 0o755);
    const parent = mkdtempSync(
      join(tmpdir(), 'visual-artifacts-video-sigint-'),
    );
    const projectDir = join(parent, 'video-mini');
    cpSync(FIXTURE_DIR, projectDir, { recursive: true });
    const outputPath = join(OUT_DIR, 'sigint.mp4');
    const privateTmp = join(parent, 'tmp');
    mkdirSync(privateTmp);
    const child = spawn(
      TSX,
      [
        CLI_ENTRY,
        'build',
        '--source-type',
        'video-project',
        projectDir,
        '--out',
        outputPath,
        '--format',
        'mp4',
      ],
      {
        cwd: WORKSPACE_ROOT,
        env: {
          ...process.env,
          VA_HYPERFRAMES_BIN: fakeBin,
          VA_VIDEO_RENDER_TIMEOUT_MS: '120000',
          TMPDIR: privateTmp,
        },
        stdio: 'ignore',
      },
    );
    const exitPromise = new Promise<{
      code: number | null;
      signal: NodeJS.Signals | null;
    }>((resolveExit) => {
      child.once('exit', (code, signal) => {
        resolveExit({ code, signal });
      });
    });
    const renderTempDir = await new Promise<string>(
      (resolveFound, rejectMissing) => {
        const deadline = Date.now() + 30_000;
        const poll = () => {
          const [found] = readdirSync(privateTmp).filter((entry) =>
            entry.startsWith('visual-artifacts-video-render-'),
          );
          if (found !== undefined) {
            resolveFound(join(privateTmp, found));
          } else if (Date.now() > deadline) {
            child.kill('SIGKILL');
            rejectMissing(
              new Error('the render temp directory never appeared within 30s'),
            );
          } else {
            setTimeout(poll, 100);
          }
        };
        poll();
      },
    );
    child.kill('SIGINT');
    const exit = await exitPromise;
    expect(exit.code).toBe(130);
    const cleanupDeadline = Date.now() + 10_000;
    let cleaned = false;
    while (Date.now() < cleanupDeadline) {
      if (!existsSync(renderTempDir)) {
        cleaned = true;
        break;
      }
      await new Promise<void>((resolveTick) => {
        setTimeout(resolveTick, 100);
      });
    }
    expect(cleaned).toBe(true);
    expect(existsSync(outputPath)).toBe(false);
    rmSync(parent, { recursive: true, force: true });
    rmSync(fakeBinDir, { recursive: true, force: true });
  }, 60_000);
});
