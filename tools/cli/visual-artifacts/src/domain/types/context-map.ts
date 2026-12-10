import type { SchemaObject } from 'ajv/dist/types';

import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry } from '../types';

export type ContextClassification = 'core' | 'supporting' | 'generic';

export type ContextRelationshipPattern =
  | 'partnership'
  | 'shared-kernel'
  | 'customer-supplier'
  | 'conformist'
  | 'anticorruption-layer'
  | 'open-host-service'
  | 'published-language'
  | 'separate-ways';

export interface ContextMapContext {
  readonly id: string;
  readonly name: string;
  readonly classification?: ContextClassification;
  readonly owner?: string;
  readonly description?: string;
}

export interface ContextMapRelationship {
  readonly from: string;
  readonly to: string;
  readonly pattern: ContextRelationshipPattern;
  readonly label?: string;
}

export interface ContextMapPayload {
  readonly title: string;
  readonly contexts: ContextMapContext[];
  readonly relationships?: ContextMapRelationship[];
}

const ID_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';

export const CONTEXT_MAP_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1 },
    contexts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', pattern: ID_PATTERN },
          name: { type: 'string', minLength: 1 },
          classification: {
            type: 'string',
            enum: ['core', 'supporting', 'generic'],
          },
          owner: { type: 'string', minLength: 1 },
          description: { type: 'string', minLength: 1 },
        },
        required: ['id', 'name'],
        additionalProperties: false,
      },
    },
    relationships: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          from: { type: 'string', minLength: 1 },
          to: { type: 'string', minLength: 1 },
          pattern: {
            type: 'string',
            enum: [
              'partnership',
              'shared-kernel',
              'customer-supplier',
              'conformist',
              'anticorruption-layer',
              'open-host-service',
              'published-language',
              'separate-ways',
            ],
          },
          label: { type: 'string', minLength: 1, maxLength: 64 },
        },
        required: ['from', 'to', 'pattern'],
        additionalProperties: false,
      },
    },
  },
  required: ['title', 'contexts'],
  additionalProperties: false,
};

const validateContextMapPayload = ajv.compile<ContextMapPayload>(
  CONTEXT_MAP_PAYLOAD_SCHEMA,
);

function validatePayloadInvariants(payload: ContextMapPayload): void {
  const ids = new Set<string>();
  for (const [index, context] of payload.contexts.entries()) {
    if (ids.has(context.id)) {
      throw new ArtifactError(
        `contexts/${index}/id context id "${context.id}" is used by more than one context`,
      );
    }
    ids.add(context.id);
  }
  for (const [index, relationship] of (payload.relationships ?? []).entries()) {
    for (const endpoint of ['from', 'to'] as const) {
      if (!ids.has(relationship[endpoint])) {
        throw new ArtifactError(
          `relationships/${index}/${endpoint} references unknown context "${relationship[endpoint]}"`,
        );
      }
    }
  }
}

export function parseContextMapPayload(value: unknown): ContextMapPayload {
  if (!validateContextMapPayload(value)) {
    throw new ArtifactError(
      `context-map payload does not match its schema: ${formatAjvErrors(validateContextMapPayload.errors)}`,
    );
  }
  validatePayloadInvariants(value);
  return value;
}

export const contextMapArtifactType: ArtifactTypeEntry = defineArtifactType({
  typeId: 'context-map',
  payloadSchema: CONTEXT_MAP_PAYLOAD_SCHEMA,
  payloadSchemaVersion: 1,
  fixtures: [
    {
      title: 'Ecoma Bounded Context Map',
      contexts: [
        {
          id: 'identity',
          name: 'Identity',
          classification: 'core',
          owner: 'platform team',
          description:
            'Passwordless login, sessions and profile management for every Ecoma app.',
        },
        {
          id: 'knowledge',
          name: 'Knowledge',
          classification: 'supporting',
          owner: 'platform team',
          description:
            'Canonical knowledge artifacts with verification evidence and impact analysis.',
        },
        {
          id: 'visual-artifacts',
          name: 'Visual Artifacts',
          classification: 'supporting',
          description:
            'Deterministic build of standalone visual artifacts with gated output.',
        },
        {
          id: 'consoles',
          name: 'Console',
          classification: 'generic',
          description: 'Consumer self-service surface.',
        },
      ],
      relationships: [
        {
          from: 'visual-artifacts',
          to: 'knowledge',
          pattern: 'customer-supplier',
          label: 'evidence links',
        },
        {
          from: 'consoles',
          to: 'identity',
          pattern: 'open-host-service',
          label: 'sessions',
        },
        {
          from: 'knowledge',
          to: 'visual-artifacts',
          pattern: 'published-language',
          label: 'artifact registry',
        },
      ],
    },
  ],
});
