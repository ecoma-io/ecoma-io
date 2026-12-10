import type { SchemaObject } from 'ajv/dist/types';

import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry } from '../types';

export type DomainModelElementKind =
  | 'aggregate'
  | 'entity'
  | 'value-object'
  | 'domain-event'
  | 'domain-service'
  | 'policy'
  | 'read-model'
  | 'port'
  | 'external-model';

export type DomainModelRelationshipKind =
  'associates' | 'references' | 'emits' | 'handles' | 'implements' | 'uses';

export interface DomainModelElement {
  readonly id: string;
  readonly name: string;
  readonly kind: DomainModelElementKind;
  readonly aggregate?: string;
  readonly identity?: string;
  readonly description?: string;
}

export interface DomainModelRelationship {
  readonly from: string;
  readonly to: string;
  readonly kind: DomainModelRelationshipKind;
  readonly label?: string;
}

export interface DomainModelPayload {
  readonly title: string;
  readonly elements: DomainModelElement[];
  readonly relationships?: DomainModelRelationship[];
}

const ID_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';

export const DOMAIN_MODEL_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1 },
    elements: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', pattern: ID_PATTERN },
          name: { type: 'string', minLength: 1 },
          kind: {
            type: 'string',
            enum: [
              'aggregate',
              'entity',
              'value-object',
              'domain-event',
              'domain-service',
              'policy',
              'read-model',
              'port',
              'external-model',
            ],
          },
          aggregate: { type: 'string', minLength: 1 },
          identity: { type: 'string', minLength: 1, maxLength: 120 },
          description: { type: 'string', minLength: 1 },
        },
        required: ['id', 'name', 'kind'],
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
          kind: {
            type: 'string',
            enum: [
              'associates',
              'references',
              'emits',
              'handles',
              'implements',
              'uses',
            ],
          },
          label: { type: 'string', minLength: 1, maxLength: 64 },
        },
        required: ['from', 'to', 'kind'],
        additionalProperties: false,
      },
    },
  },
  required: ['title', 'elements'],
  additionalProperties: false,
};

const validateDomainModelPayload = ajv.compile<DomainModelPayload>(
  DOMAIN_MODEL_PAYLOAD_SCHEMA,
);

function validatePayloadInvariants(payload: DomainModelPayload): void {
  const byId = new Map<string, DomainModelElement>();
  for (const [index, element] of payload.elements.entries()) {
    if (byId.has(element.id)) {
      throw new ArtifactError(
        `elements/${index}/id element id "${element.id}" is used by more than one element`,
      );
    }
    byId.set(element.id, element);
  }
  for (const [index, element] of payload.elements.entries()) {
    if (element.aggregate === undefined) {
      continue;
    }
    if (element.kind === 'aggregate') {
      throw new ArtifactError(
        `elements/${index}/aggregate an aggregate element cannot belong to another aggregate`,
      );
    }
    const owner = byId.get(element.aggregate);
    if (owner === undefined) {
      throw new ArtifactError(
        `elements/${index}/aggregate references unknown aggregate "${element.aggregate}"`,
      );
    }
    if (owner.kind !== 'aggregate') {
      throw new ArtifactError(
        `elements/${index}/aggregate "${element.aggregate}" is not an aggregate element`,
      );
    }
  }
  for (const [index, relationship] of (payload.relationships ?? []).entries()) {
    for (const endpoint of ['from', 'to'] as const) {
      if (!byId.has(relationship[endpoint])) {
        throw new ArtifactError(
          `relationships/${index}/${endpoint} references unknown element "${relationship[endpoint]}"`,
        );
      }
    }
  }
}

export function parseDomainModelPayload(value: unknown): DomainModelPayload {
  if (!validateDomainModelPayload(value)) {
    throw new ArtifactError(
      `domain-model payload does not match its schema: ${formatAjvErrors(validateDomainModelPayload.errors)}`,
    );
  }
  validatePayloadInvariants(value);
  return value;
}

export const domainModelArtifactType: ArtifactTypeEntry = defineArtifactType({
  typeId: 'domain-model',
  payloadSchema: DOMAIN_MODEL_PAYLOAD_SCHEMA,
  payloadSchemaVersion: 1,
  fixtures: [
    {
      title: 'Identity Domain Model',
      elements: [
        {
          id: 'session',
          name: 'Session',
          kind: 'aggregate',
          identity: 'SessionId',
          description:
            'A signed-in browser session bound to a verified credential.',
        },
        {
          id: 'session-token',
          name: 'SessionToken',
          kind: 'value-object',
          aggregate: 'session',
          description: 'Opaque bearer token with an expiry instant.',
        },
        {
          id: 'session-started',
          name: 'SessionStarted',
          kind: 'domain-event',
          aggregate: 'session',
          description: 'Raised when a session is established.',
        },
        {
          id: 'credential',
          name: 'Credential',
          kind: 'entity',
          identity: 'CredentialId',
          description: 'A passkey or one-time code owned by a user.',
        },
        {
          id: 'session-policy',
          name: 'SessionPolicy',
          kind: 'policy',
          description: 'Decides token lifetime and rotation on risk signals.',
        },
        {
          id: 'session-store',
          name: 'SessionStore',
          kind: 'port',
          description: 'Persistence port for sessions.',
        },
      ],
      relationships: [
        { from: 'session', to: 'session-token', kind: 'references' },
        { from: 'session', to: 'session-started', kind: 'emits' },
        { from: 'session', to: 'credential', kind: 'references' },
        { from: 'session-policy', to: 'session', kind: 'handles' },
        { from: 'session', to: 'session-store', kind: 'uses' },
      ],
    },
  ],
});
