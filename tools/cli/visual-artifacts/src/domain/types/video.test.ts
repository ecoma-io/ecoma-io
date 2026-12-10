import { describe, expect, it } from 'vitest';

import { ArtifactError } from '../errors';
import {
  VIDEO_PAYLOAD_SCHEMA,
  isStoryboardPayload,
  parseVideoPayload,
  videoArtifactType,
} from './video';

const descriptor = {
  title: 'demo',
  compositionId: 'demo',
  duration_s: 4,
  width: 1920,
  height: 1080,
  fps: 30,
  sourceDir: 'projects/demo',
};

function storyboardPayload(overrides: Record<string, unknown> = {}) {
  return {
    title: 'demo',
    compositionId: 'demo',
    duration_s: 4,
    width: 1920,
    height: 1080,
    fps: 30,
    storyboard: {
      scenes: [{ template: 'title', duration_s: 4, data: { title: 'Hello' } }],
    },
    ...overrides,
  };
}

describe('video payload schema v2', () => {
  it('declares payload schema version 2 with the v1 descriptor fixture preserved', () => {
    expect(videoArtifactType.payloadSchemaVersion).toBe(2);
    expect(videoArtifactType.fixtures[0]).toMatchObject({
      title: 'video-mini',
      sourceDir: 'tools/cli/visual-artifacts/tests/.fixtures/video-mini',
    });
  });

  it('accepts a v1 descriptor payload', () => {
    const parsed = parseVideoPayload(descriptor);
    expect(isStoryboardPayload(parsed)).toBe(false);
    expect(parsed).toEqual(descriptor);
  });

  it('accepts a storyboard payload without sourceDir', () => {
    const parsed = parseVideoPayload(storyboardPayload());
    expect(isStoryboardPayload(parsed)).toBe(true);
  });

  it('accepts a storyboard payload carrying captions and narration tracks', () => {
    const payload = storyboardPayload({
      storyboard: {
        scenes: [
          { template: 'title', duration_s: 2, data: { title: 'Hello' } },
          { template: 'end-card', duration_s: 2, data: { title: 'Bye' } },
        ],
        captions: [{ scene: 0, text: 'Hello caption' }],
        narration: {
          mode: 'audio-files',
          tracks: [
            {
              scene: 0,
              src: 'audio/track-0.wav',
              volume: 1,
              fade_in_s: 0.2,
              fade_out_s: 0.3,
            },
          ],
        },
      },
    });
    expect(() => parseVideoPayload(payload)).not.toThrow();
  });

  it('rejects a payload carrying both sourceDir and storyboard', () => {
    expect(() =>
      parseVideoPayload({ ...storyboardPayload(), sourceDir: 'projects/demo' }),
    ).toThrow(ArtifactError);
  });

  it('rejects a payload carrying neither sourceDir nor storyboard', () => {
    const { sourceDir: _sourceDir, ...withoutSource } = descriptor;
    expect(() => parseVideoPayload(withoutSource)).toThrow(/does not match/);
  });

  it('rejects unknown top-level fields', () => {
    expect(() => parseVideoPayload({ ...descriptor, extra: true })).toThrow(
      ArtifactError,
    );
  });

  it('rejects a missing required descriptor field', () => {
    const { fps: _fps, ...withoutFps } = descriptor;
    expect(() => parseVideoPayload(withoutFps)).toThrow(/fps/);
  });

  it('rejects an empty scene list and more than 24 scenes', () => {
    expect(() =>
      parseVideoPayload(
        storyboardPayload({
          storyboard: { scenes: [] },
        }),
      ),
    ).toThrow(ArtifactError);
    const scenes = Array.from({ length: 25 }, () => ({
      template: 'title',
      duration_s: 1,
      data: { title: 'x' },
    }));
    expect(() =>
      parseVideoPayload(storyboardPayload({ storyboard: { scenes } })),
    ).toThrow(ArtifactError);
  });

  it('rejects unknown templates and non-positive scene durations', () => {
    expect(() =>
      parseVideoPayload(
        storyboardPayload({
          storyboard: {
            scenes: [{ template: 'explainer', duration_s: 1, data: {} }],
          },
        }),
      ),
    ).toThrow(ArtifactError);
    expect(() =>
      parseVideoPayload(
        storyboardPayload({
          storyboard: {
            scenes: [{ template: 'title', duration_s: 0, data: {} }],
          },
        }),
      ),
    ).toThrow(ArtifactError);
    expect(() =>
      parseVideoPayload(
        storyboardPayload({
          storyboard: {
            scenes: [{ template: 'title', duration_s: 61, data: {} }],
          },
        }),
      ),
    ).toThrow(ArtifactError);
  });

  it('rejects unknown keys inside scenes, captions and narration', () => {
    expect(() =>
      parseVideoPayload(
        storyboardPayload({
          storyboard: {
            scenes: [
              { template: 'title', duration_s: 1, data: {}, extra: true },
            ],
          },
        }),
      ),
    ).toThrow(ArtifactError);
    expect(() =>
      parseVideoPayload(
        storyboardPayload({
          storyboard: {
            scenes: [{ template: 'title', duration_s: 1, data: {} }],
            captions: [{ scene: 0, text: 'x', align: 'center' }],
          },
        }),
      ),
    ).toThrow(ArtifactError);
    expect(() =>
      parseVideoPayload(
        storyboardPayload({
          storyboard: {
            scenes: [{ template: 'title', duration_s: 1, data: {} }],
            narration: {
              mode: 'tts',
              tracks: [{ scene: 0, src: 'a.wav' }],
            },
          },
        }),
      ),
    ).toThrow(ArtifactError);
  });

  it('rejects narration volume outside the hyperframes gain range', () => {
    expect(() =>
      parseVideoPayload(
        storyboardPayload({
          storyboard: {
            scenes: [{ template: 'title', duration_s: 1, data: {} }],
            narration: {
              mode: 'audio-files',
              tracks: [{ scene: 0, src: 'a.wav', volume: 4 }],
            },
          },
        }),
      ),
    ).toThrow(ArtifactError);
  });

  it('bounds captions to 60 entries', () => {
    const captions = Array.from({ length: 61 }, () => ({
      scene: 0,
      text: 'x',
    }));
    expect(() =>
      parseVideoPayload(
        storyboardPayload({
          storyboard: {
            scenes: [{ template: 'title', duration_s: 1, data: {} }],
            captions,
          },
        }),
      ),
    ).toThrow(/captions/);
  });

  it('keeps the published payload schema stable as a JSON-schema object', () => {
    expect(VIDEO_PAYLOAD_SCHEMA).toMatchObject({
      type: 'object',
      required: [
        'title',
        'compositionId',
        'duration_s',
        'width',
        'height',
        'fps',
      ],
      additionalProperties: false,
    });
    expect(VIDEO_PAYLOAD_SCHEMA.anyOf).toHaveLength(2);
  });
});
