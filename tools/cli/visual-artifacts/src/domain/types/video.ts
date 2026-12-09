import type { JSONSchemaType } from 'ajv/dist/types/json-schema';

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

export const VIDEO_PAYLOAD_SCHEMA: JSONSchemaType<VideoDescriptor> = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1 },
    compositionId: { type: 'string', minLength: 1 },
    duration_s: { type: 'number', exclusiveMinimum: 0 },
    width: { type: 'number', exclusiveMinimum: 0 },
    height: { type: 'number', exclusiveMinimum: 0 },
    fps: { type: 'number', exclusiveMinimum: 0 },
    sourceDir: { type: 'string', minLength: 1 },
  },
  required: [
    'title',
    'compositionId',
    'duration_s',
    'width',
    'height',
    'fps',
    'sourceDir',
  ],
  additionalProperties: false,
};

const validateVideoPayload = ajv.compile(VIDEO_PAYLOAD_SCHEMA);

export function parseVideoDescriptor(value: unknown): VideoDescriptor {
  if (!validateVideoPayload(value)) {
    throw new ArtifactError(
      `video payload does not match its schema: ${formatAjvErrors(validateVideoPayload.errors)}`,
    );
  }
  return value;
}

export const VIDEO_AUTHORING_REF =
  'tools/cli/visual-artifacts/docs/design/video.md';

export const videoArtifactType: ArtifactTypeEntry = defineArtifactType({
  typeId: 'video',
  payloadSchema: VIDEO_PAYLOAD_SCHEMA,
  payloadSchemaVersion: 1,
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
  authoringRef: VIDEO_AUTHORING_REF,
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
