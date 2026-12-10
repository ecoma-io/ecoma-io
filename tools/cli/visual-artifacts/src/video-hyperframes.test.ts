import { describe, expect, it } from 'vitest';

import {
  hyperframesProcessEnv,
  staticFfmpegPath,
  staticFfprobePath,
} from './video-hyperframes';

describe('hyperframesProcessEnv', () => {
  it('builds the env from the allowlist and pins the static ffmpeg/ffprobe paths', () => {
    const ffmpegPath = staticFfmpegPath();
    const ffprobePath = staticFfprobePath();
    const env = hyperframesProcessEnv({
      PATH: '/usr/bin',
      SECRET_TOKEN: 'planted',
      HYPERFRAMES_CACHE_DIR: '/cache/hyperframes',
    });

    expect(env.SECRET_TOKEN).toBeUndefined();
    expect(env.PATH).toBe('/usr/bin');
    expect(env.HYPERFRAMES_CACHE_DIR).toBe('/cache/hyperframes');
    expect(env.HYPERFRAMES_FFMPEG_PATH).toBe(ffmpegPath);
    expect(env.HYPERFRAMES_FFPROBE_PATH).toBe(ffprobePath);
  });

  it('resolves the pinned tools from the installed static packages', () => {
    const ffmpegPath = staticFfmpegPath();
    const ffprobePath = staticFfprobePath();

    expect(ffmpegPath).toBeDefined();
    expect(ffprobePath).toBeDefined();
    expect(ffmpegPath?.length).toBeGreaterThan(0);
    expect(ffprobePath?.length).toBeGreaterThan(0);
  });
});
