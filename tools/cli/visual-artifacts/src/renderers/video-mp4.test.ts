import { afterEach, describe, expect, it } from 'vitest';

import { envTimeoutMs } from '../video-hyperframes';
import {
  VIDEO_RENDER_TIMEOUT_MS,
  renderArgs,
  renderSidecarPatch,
} from './video-mp4';

describe('renderArgs', () => {
  it('builds the hyperframes render argv with fps, determinism flags and output path', () => {
    expect(renderArgs(30, '/tmp/out/artifact.mp4', false)).toEqual([
      'render',
      '--fps',
      '30',
      '--no-best-effort',
      '--no-browser-gpu',
      '-o',
      '/tmp/out/artifact.mp4',
    ]);
  });

  it('requests the docker render when cross-machine determinism is on', () => {
    expect(renderArgs(30, '/tmp/out/artifact.mp4', true)).toContain('--docker');
  });

  it('stringifies non-integer fps values exactly', () => {
    expect(renderArgs(29.97, 'out.mp4', false)).toContain('29.97');
  });
});

describe('renderSidecarPatch', () => {
  it('produces the render block from the descriptor and engine version', () => {
    expect(
      renderSidecarPatch(
        {
          fps: 30,
          width: 320,
          height: 240,
          duration_s: 1,
          compositionId: 'mini',
        },
        '0.10.25',
      ),
    ).toEqual({
      render: {
        engine: 'hyperframes',
        engine_version: '0.10.25',
        format_id: 'mp4',
        fps: 30,
        width: 320,
        height: 240,
        duration_s: 1,
        composition_id: 'mini',
      },
    });
  });
});

describe('VIDEO_RENDER_TIMEOUT_MS', () => {
  it('bounds the render subprocess', () => {
    expect(VIDEO_RENDER_TIMEOUT_MS).toBeGreaterThan(0);
  });
});

describe('VA_VIDEO_RENDER_TIMEOUT_MS override', () => {
  afterEach(() => {
    delete process.env.VA_VIDEO_RENDER_TIMEOUT_MS;
  });

  it('falls back to the default when unset', () => {
    expect(
      envTimeoutMs('VA_VIDEO_RENDER_TIMEOUT_MS', VIDEO_RENDER_TIMEOUT_MS),
    ).toBe(VIDEO_RENDER_TIMEOUT_MS);
  });

  it('falls back to the default when not a positive integer', () => {
    for (const value of ['abc', '0', '-5']) {
      process.env.VA_VIDEO_RENDER_TIMEOUT_MS = value;
      expect(
        envTimeoutMs('VA_VIDEO_RENDER_TIMEOUT_MS', VIDEO_RENDER_TIMEOUT_MS),
      ).toBe(VIDEO_RENDER_TIMEOUT_MS);
    }
  });

  it('honors a positive override', () => {
    process.env.VA_VIDEO_RENDER_TIMEOUT_MS = '1000';
    expect(
      envTimeoutMs('VA_VIDEO_RENDER_TIMEOUT_MS', VIDEO_RENDER_TIMEOUT_MS),
    ).toBe(1000);
  });
});
