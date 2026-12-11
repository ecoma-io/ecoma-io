import type { SchemaObject } from 'ajv/dist/types';

import { isPlainObject } from '../canonical';
import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry, VideoRenderBlock } from '../types';

export interface VideoDescriptor {
  readonly title: string;
  readonly compositionId: string;
  readonly duration_s: number;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly sourceDir: string;
}

export type StoryboardTemplateId =
  | 'title'
  | 'section'
  | 'code-steps'
  | 'diff-walk'
  | 'terminal'
  | 'diagram'
  | 'chart'
  | 'end-card';

export const STORYBOARD_TEMPLATE_IDS: readonly StoryboardTemplateId[] = [
  'title',
  'section',
  'code-steps',
  'diff-walk',
  'terminal',
  'diagram',
  'chart',
  'end-card',
];

export interface StoryboardScene {
  readonly template: StoryboardTemplateId;
  readonly duration_s: number;
  readonly data: Record<string, unknown>;
}

export interface StoryboardCaption {
  readonly scene: number;
  readonly text: string;
  readonly offset_s?: number;
  readonly duration_s?: number;
}

export interface StoryboardAudioTrack {
  readonly scene: number;
  readonly src: string;
  readonly volume?: number;
  readonly fade_in_s?: number;
  readonly fade_out_s?: number;
}

export interface VideoStoryboardContent {
  readonly scenes: readonly StoryboardScene[];
  readonly captions?: readonly StoryboardCaption[];
  readonly narration?: {
    readonly mode: 'audio-files';
    readonly tracks: readonly StoryboardAudioTrack[];
  };
}

export interface VideoStoryboardPayload {
  readonly title: string;
  readonly compositionId: string;
  readonly duration_s: number;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly storyboard: VideoStoryboardContent;
}

export type VideoPayload = VideoDescriptor | VideoStoryboardPayload;

export const VIDEO_STORYBOARD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    scenes: {
      type: 'array',
      minItems: 1,
      maxItems: 24,
      items: {
        type: 'object',
        properties: {
          template: { enum: [...STORYBOARD_TEMPLATE_IDS] },
          duration_s: { type: 'number', exclusiveMinimum: 0, maximum: 60 },
          data: { type: 'object', required: [], additionalProperties: true },
        },
        required: ['template', 'duration_s', 'data'],
        additionalProperties: false,
      },
    },
    captions: {
      type: 'array',
      maxItems: 60,
      items: {
        type: 'object',
        properties: {
          scene: { type: 'integer', minimum: 0 },
          text: { type: 'string', minLength: 1, maxLength: 200 },
          offset_s: { type: 'number', minimum: 0 },
          duration_s: { type: 'number', exclusiveMinimum: 0 },
        },
        required: ['scene', 'text'],
        additionalProperties: false,
      },
    },
    narration: {
      type: 'object',
      properties: {
        mode: { const: 'audio-files' },
        tracks: {
          type: 'array',
          minItems: 1,
          maxItems: 8,
          items: {
            type: 'object',
            properties: {
              scene: { type: 'integer', minimum: 0 },
              src: { type: 'string', minLength: 1 },
              volume: { type: 'number', minimum: 0, maximum: 3.98 },
              fade_in_s: { type: 'number', minimum: 0, maximum: 5 },
              fade_out_s: { type: 'number', minimum: 0, maximum: 5 },
            },
            required: ['scene', 'src'],
            additionalProperties: false,
          },
        },
      },
      required: ['mode', 'tracks'],
      additionalProperties: false,
    },
  },
  required: ['scenes'],
  additionalProperties: false,
};

export const VIDEO_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1 },
    compositionId: { type: 'string', minLength: 1 },
    duration_s: { type: 'number', exclusiveMinimum: 0 },
    width: { type: 'number', exclusiveMinimum: 0, maximum: 4096 },
    height: { type: 'number', exclusiveMinimum: 0, maximum: 4096 },
    fps: { type: 'number', exclusiveMinimum: 0 },
    sourceDir: { type: 'string', minLength: 1 },
    storyboard: VIDEO_STORYBOARD_SCHEMA,
  },
  required: ['title', 'compositionId', 'duration_s', 'width', 'height', 'fps'],
  anyOf: [
    { required: ['storyboard'], not: { required: ['sourceDir'] } },
    { required: ['sourceDir'], not: { required: ['storyboard'] } },
  ],
  additionalProperties: false,
};

const validateVideoPayload = ajv.compile(VIDEO_PAYLOAD_SCHEMA);

export function parseVideoPayload(value: unknown): VideoPayload {
  if (!validateVideoPayload(value)) {
    throw new ArtifactError(
      `video payload does not match its schema: ${formatAjvErrors(validateVideoPayload.errors)}`,
    );
  }
  return value as VideoPayload;
}

export function isStoryboardPayload(
  payload: VideoPayload,
): payload is VideoStoryboardPayload {
  return isPlainObject(payload) && 'storyboard' in payload;
}

export const videoArtifactType: ArtifactTypeEntry = defineArtifactType({
  typeId: 'video',
  payloadSchema: VIDEO_PAYLOAD_SCHEMA,
  payloadSchemaVersion: 2,
  requiredSourceTypes: ['video-project', 'video-storyboard'],
  fixtures: [
    {
      title: 'video-mini',
      compositionId: 'mini',
      duration_s: 1,
      width: 320,
      height: 240,
      fps: 30,
      sourceDir: 'tools/cli/visual-artifacts/tests/.fixtures/video-mini',
    },
  ],
});

function stringField(
  block: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = block[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function positiveNumberField(
  block: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = block[key];
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

export function parseRenderPatch(
  patch: Record<string, unknown>,
): VideoRenderBlock | undefined {
  const render = patch.render;
  if (!isPlainObject(render)) {
    return undefined;
  }
  const engine = stringField(render, 'engine');
  const engineVersion = stringField(render, 'engine_version');
  const formatId = stringField(render, 'format_id');
  const compositionId = stringField(render, 'composition_id');
  const fps = positiveNumberField(render, 'fps');
  const width = positiveNumberField(render, 'width');
  const height = positiveNumberField(render, 'height');
  const durationS = positiveNumberField(render, 'duration_s');
  if (
    engine === undefined ||
    engineVersion === undefined ||
    formatId === undefined ||
    compositionId === undefined ||
    fps === undefined ||
    width === undefined ||
    height === undefined ||
    durationS === undefined
  ) {
    return undefined;
  }
  return {
    engine,
    engine_version: engineVersion,
    format_id: formatId,
    fps,
    width,
    height,
    duration_s: durationS,
    composition_id: compositionId,
  };
}
