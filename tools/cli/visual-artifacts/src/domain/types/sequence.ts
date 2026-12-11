import type { SchemaObject } from 'ajv/dist/types';

import { ArtifactError } from '../errors';
import { ajv, formatAjvErrors } from '../schemas';

export type SequenceMessageVariant = 'sync' | 'async' | 'return';

export interface SequenceParticipant {
  readonly id: string;
  readonly label: string;
  readonly sublabel?: string;
}

export interface SequenceMessage {
  readonly from: string;
  readonly to: string;
  readonly label: string;
  readonly variant?: SequenceMessageVariant;
}

export interface SequencePayload {
  readonly title: string;
  readonly participants: readonly SequenceParticipant[];
  readonly messages: readonly SequenceMessage[];
}

export const SEQUENCE_ID_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';
const SEQUENCE_PARTICIPANT_MAX = 12;
const SEQUENCE_MESSAGE_MAX = 80;

const SEQUENCE_PARTICIPANT_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: SEQUENCE_ID_PATTERN, maxLength: 64 },
    label: { type: 'string', minLength: 1, maxLength: 200 },
    sublabel: { type: 'string', minLength: 1, maxLength: 120 },
  },
  required: ['id', 'label'],
  additionalProperties: false,
};

const SEQUENCE_MESSAGE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    from: { type: 'string', pattern: SEQUENCE_ID_PATTERN, maxLength: 64 },
    to: { type: 'string', pattern: SEQUENCE_ID_PATTERN, maxLength: 64 },
    label: { type: 'string', minLength: 1, maxLength: 120 },
    variant: {
      type: 'string',
      enum: ['sync', 'async', 'return'],
    },
  },
  required: ['from', 'to', 'label'],
  additionalProperties: false,
};

export const SEQUENCE_PAYLOAD_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    participants: {
      type: 'array',
      minItems: 2,
      maxItems: SEQUENCE_PARTICIPANT_MAX,
      items: SEQUENCE_PARTICIPANT_SCHEMA,
    },
    messages: {
      type: 'array',
      minItems: 1,
      maxItems: SEQUENCE_MESSAGE_MAX,
      items: SEQUENCE_MESSAGE_SCHEMA,
    },
  },
  required: ['title', 'participants', 'messages'],
  additionalProperties: false,
};

const validateShape = ajv.compile<SequencePayload>(SEQUENCE_PAYLOAD_SCHEMA);

function validateReferences(payload: SequencePayload): void {
  const participantIds = new Set<string>();
  for (const [index, participant] of payload.participants.entries()) {
    if (participantIds.has(participant.id)) {
      throw new ArtifactError(
        `participants/${index}/id participant id "${participant.id}" is used more than once`,
      );
    }
    participantIds.add(participant.id);
  }
  for (const [index, message] of payload.messages.entries()) {
    for (const endpoint of ['from', 'to'] as const) {
      if (!participantIds.has(message[endpoint])) {
        throw new ArtifactError(
          `messages/${index}/${endpoint} "${message[endpoint]}" does not match any participant id`,
        );
      }
    }
  }
}

export function parseSequencePayload(
  value: unknown,
  path: string,
): SequencePayload {
  if (!validateShape(value)) {
    throw new ArtifactError(`${path} ${formatAjvErrors(validateShape.errors)}`);
  }
  const payload = value;
  validateReferences(payload);
  return payload;
}
