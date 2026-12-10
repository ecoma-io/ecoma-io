import type { SchemaObject } from 'ajv/dist/types';

import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry } from '../types';

export type FlowMapSubject = 'code' | 'data';

export type FlowParticipantKind =
  'actor' | 'service' | 'store' | 'queue' | 'external';

export type FlowStepKind = 'sync' | 'async';

export interface FlowParticipant {
  readonly id: string;
  readonly name: string;
  readonly kind: FlowParticipantKind;
  readonly description?: string;
}

export interface FlowTransfer {
  readonly name: string;
  readonly shape?: string;
}

export interface FlowStep {
  readonly from: string;
  readonly to: string;
  readonly label: string;
  readonly kind: FlowStepKind;
  readonly transfer?: FlowTransfer;
  readonly note?: string;
}

export interface FlowMapPayload {
  readonly title: string;
  readonly subject: FlowMapSubject;
  readonly participants: FlowParticipant[];
  readonly steps: FlowStep[];
}

const ID_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';

export const FLOW_MAP_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1 },
    subject: { type: 'string', enum: ['code', 'data'] },
    participants: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', pattern: ID_PATTERN },
          name: { type: 'string', minLength: 1 },
          kind: {
            type: 'string',
            enum: ['actor', 'service', 'store', 'queue', 'external'],
          },
          description: { type: 'string', minLength: 1 },
        },
        required: ['id', 'name', 'kind'],
        additionalProperties: false,
      },
    },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          from: { type: 'string', minLength: 1 },
          to: { type: 'string', minLength: 1 },
          label: { type: 'string', minLength: 1, maxLength: 120 },
          kind: { type: 'string', enum: ['sync', 'async'] },
          transfer: {
            type: 'object',
            properties: {
              name: { type: 'string', minLength: 1, maxLength: 120 },
              shape: { type: 'string', minLength: 1, maxLength: 240 },
            },
            required: ['name'],
            additionalProperties: false,
          },
          note: { type: 'string', minLength: 1, maxLength: 500 },
        },
        required: ['from', 'to', 'label', 'kind'],
        additionalProperties: false,
      },
    },
  },
  required: ['title', 'subject', 'participants', 'steps'],
  additionalProperties: false,
};

const validateFlowMapPayload = ajv.compile<FlowMapPayload>(
  FLOW_MAP_PAYLOAD_SCHEMA,
);

function validatePayloadInvariants(payload: FlowMapPayload): void {
  const ids = new Set<string>();
  for (const [index, participant] of payload.participants.entries()) {
    if (ids.has(participant.id)) {
      throw new ArtifactError(
        `participants/${index}/id participant id "${participant.id}" is used by more than one participant`,
      );
    }
    ids.add(participant.id);
  }
  for (const [index, step] of payload.steps.entries()) {
    for (const endpoint of ['from', 'to'] as const) {
      if (!ids.has(step[endpoint])) {
        throw new ArtifactError(
          `steps/${index}/${endpoint} references unknown participant "${step[endpoint]}"`,
        );
      }
    }
  }
}

export function parseFlowMapPayload(value: unknown): FlowMapPayload {
  if (!validateFlowMapPayload(value)) {
    throw new ArtifactError(
      `flow-map payload does not match its schema: ${formatAjvErrors(validateFlowMapPayload.errors)}`,
    );
  }
  validatePayloadInvariants(value);
  return value;
}

export const flowMapArtifactType: ArtifactTypeEntry = defineArtifactType({
  typeId: 'flow-map',
  payloadSchema: FLOW_MAP_PAYLOAD_SCHEMA,
  payloadSchemaVersion: 1,
  fixtures: [
    {
      title: 'Build Pipeline Data Flow',
      subject: 'data',
      participants: [
        {
          id: 'author',
          name: 'Artifact author',
          kind: 'actor',
          description: 'Writes the artifact model or source fixture.',
        },
        {
          id: 'cli',
          name: 'visual-artifacts CLI',
          kind: 'service',
          description: 'Loads, validates, renders and gates the artifact.',
        },
        {
          id: 'sidecar',
          name: 'Sidecar store',
          kind: 'store',
          description: 'Records output hash, sources and fingerprints.',
        },
        {
          id: 'browser',
          name: 'Reviewer browser',
          kind: 'external',
          description: 'Opens the standalone artifact without network access.',
        },
      ],
      steps: [
        {
          from: 'author',
          to: 'cli',
          label: 'submits source',
          kind: 'sync',
          transfer: {
            name: 'Artifact Model',
            shape: '{ schema_version, artifact_type, payload }',
          },
        },
        {
          from: 'cli',
          to: 'sidecar',
          label: 'writes output record',
          kind: 'sync',
          transfer: {
            name: 'Sidecar metadata',
            shape: '{ output_sha256, source_fingerprints }',
          },
        },
        {
          from: 'cli',
          to: 'browser',
          label: 'hands off standalone HTML',
          kind: 'async',
          transfer: {
            name: 'HTML document',
            shape: 'single file, inline assets',
          },
        },
      ],
    },
  ],
});
