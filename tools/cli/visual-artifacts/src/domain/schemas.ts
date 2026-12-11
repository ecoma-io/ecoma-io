import Ajv from 'ajv/dist/2020.js';
import type { ValidateFunction, SchemaObject } from 'ajv/dist/types';
import type { JSONSchemaType } from 'ajv/dist/types/json-schema';

import type { EmbeddedMetadata, SidecarMetadata } from './types';

export const ajv = new Ajv({ allErrors: true });

export const EMBEDDED_METADATA_SCHEMA: JSONSchemaType<EmbeddedMetadata> = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    schema_version: { type: 'integer', minimum: 1 },
    artifact_type: { type: 'string', minLength: 1 },
    generator: { type: 'string', minLength: 1 },
    generator_version: { type: 'string', minLength: 1 },
    payload_schema_version: { type: 'integer', minimum: 1 },
  },
  required: [
    'schema_version',
    'artifact_type',
    'generator',
    'generator_version',
    'payload_schema_version',
  ],
  additionalProperties: false,
};

export const SIDECAR_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    schema_version: { type: 'integer', minimum: 1 },
    artifact_type: { type: 'string', minLength: 1 },
    generator: { type: 'string', minLength: 1 },
    generator_version: { type: 'string', minLength: 1 },
    payload_schema_version: { type: 'integer', minimum: 1 },
    created_at: { type: 'string', minLength: 1 },
    output: { type: 'string', minLength: 1 },
    output_sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
    sidecar_seal: { type: 'string', pattern: '^[0-9a-f]{64}$' },
    source_fingerprints: {
      type: 'object',
      additionalProperties: { type: 'string' },
      required: [],
    },
    evidence_fingerprints: {
      type: 'object',
      additionalProperties: { type: 'string', pattern: '^[0-9a-f]{64}$' },
      required: [],
    },
    sources: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          source_type: { type: 'string', minLength: 1 },
          ref: { type: 'object' },
        },
        required: ['source_type', 'ref'],
        additionalProperties: false,
      },
    },
    formats: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          format_id: { type: 'string', minLength: 1 },
          validated: { type: 'boolean' },
          findings_summary: {
            type: 'object',
            properties: {
              errors: { type: 'integer', minimum: 0 },
              warnings: { type: 'integer', minimum: 0 },
            },
            required: ['errors', 'warnings'],
            additionalProperties: false,
          },
        },
        required: ['format_id', 'validated', 'findings_summary'],
        additionalProperties: false,
      },
      minItems: 1,
    },
    render: {
      type: 'object',
      properties: {
        engine: { type: 'string', minLength: 1 },
        engine_version: { type: 'string', minLength: 1 },
        format_id: { type: 'string', minLength: 1 },
        fps: { type: 'number', exclusiveMinimum: 0 },
        width: { type: 'number', exclusiveMinimum: 0 },
        height: { type: 'number', exclusiveMinimum: 0 },
        duration_s: { type: 'number', exclusiveMinimum: 0 },
        composition_id: { type: 'string', minLength: 1 },
      },
      required: [
        'engine',
        'engine_version',
        'format_id',
        'fps',
        'width',
        'height',
        'duration_s',
        'composition_id',
      ],
      additionalProperties: false,
    },
  },
  required: [
    'schema_version',
    'artifact_type',
    'generator',
    'generator_version',
    'payload_schema_version',
    'created_at',
    'output',
    'source_fingerprints',
    'sources',
    'formats',
  ],
};

const validateEmbeddedMetadata = ajv.compile(EMBEDDED_METADATA_SCHEMA);
const validateSidecar: ValidateFunction<SidecarMetadata> =
  ajv.compile<SidecarMetadata>(SIDECAR_SCHEMA);

export function parseEmbeddedMetadata(
  value: unknown,
): EmbeddedMetadata | undefined {
  return validateEmbeddedMetadata(value) ? value : undefined;
}

export function parseSidecarMetadata(
  value: unknown,
): SidecarMetadata | undefined {
  return validateSidecar(value) ? value : undefined;
}

export function formatAjvErrors(errors: ValidateFunction['errors']): string {
  return (errors ?? [])
    .map((issue) => `${issue.instancePath || '(root)'} ${issue.message ?? ''}`)
    .join('; ');
}

export function compilePayloadSchema(schema: SchemaObject): ValidateFunction {
  return ajv.compile(schema);
}
