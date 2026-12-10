import type { SchemaObject } from 'ajv/dist/types';

import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry } from '../types';
import type { EvidenceKind } from './report';

export type TimelineOntology = 'architecture-decisions' | 'development-history';

export type TimelineEventStatus =
  'proposed' | 'accepted' | 'superseded' | 'deprecated' | 'rejected';

export interface TimelineEventRef {
  readonly kind: EvidenceKind;
  readonly ref: string;
  readonly path?: string;
  readonly line?: number;
  readonly detail?: string;
  readonly sourceId?: string;
  readonly quote?: string;
}

export interface TimelineEvent {
  readonly id: string;
  readonly date: string;
  readonly title: string;
  readonly summary?: string;
  readonly status?: TimelineEventStatus;
  readonly refs?: readonly TimelineEventRef[];
}

export interface TimelinePayload {
  readonly title: string;
  readonly ontology: TimelineOntology;
  readonly events: TimelineEvent[];
}

const EVIDENCE_REF_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    kind: {
      type: 'string',
      enum: ['file', 'commit', 'command', 'url', 'artifact', 'observation'],
    },
    ref: { type: 'string', minLength: 1, maxLength: 500 },
    path: { type: 'string', minLength: 1, maxLength: 300 },
    line: { type: 'integer', minimum: 1 },
    detail: { type: 'string', minLength: 1, maxLength: 1000 },
    sourceId: { type: 'string', minLength: 1, maxLength: 200 },
    quote: { type: 'string', minLength: 1, maxLength: 500 },
  },
  required: ['kind', 'ref'],
  additionalProperties: false,
};

const ID_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';
const DATE_PATTERN = '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';

export const TIMELINE_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1 },
    ontology: {
      type: 'string',
      enum: ['architecture-decisions', 'development-history'],
    },
    events: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', pattern: ID_PATTERN },
          date: { type: 'string', pattern: DATE_PATTERN },
          title: { type: 'string', minLength: 1 },
          summary: { type: 'string', minLength: 1 },
          status: {
            type: 'string',
            enum: [
              'proposed',
              'accepted',
              'superseded',
              'deprecated',
              'rejected',
            ],
          },
          refs: { type: 'array', items: EVIDENCE_REF_SCHEMA },
        },
        required: ['id', 'date', 'title'],
        additionalProperties: false,
      },
    },
  },
  required: ['title', 'ontology', 'events'],
  additionalProperties: false,
};

const validateTimelinePayload = ajv.compile<TimelinePayload>(
  TIMELINE_PAYLOAD_SCHEMA,
);

function isRealCalendarDate(date: string): boolean {
  const parsed = new Date(`${date}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date)
  );
}

function validateEvents(payload: TimelinePayload): void {
  const seen = new Set<string>();
  for (const [index, event] of payload.events.entries()) {
    if (seen.has(event.id)) {
      throw new ArtifactError(
        `events/${index}/id event id "${event.id}" is used by more than one event`,
      );
    }
    seen.add(event.id);
    if (!isRealCalendarDate(event.date)) {
      throw new ArtifactError(
        `events/${index}/date "${event.date}" is not a real calendar date`,
      );
    }
    if (
      event.status !== undefined &&
      payload.ontology === 'development-history'
    ) {
      throw new ArtifactError(
        `events/${index}/status decision statuses are only valid for the architecture-decisions ontology`,
      );
    }
  }
}

export function parseTimelinePayload(value: unknown): TimelinePayload {
  if (!validateTimelinePayload(value)) {
    throw new ArtifactError(
      `timeline payload does not match its schema: ${formatAjvErrors(validateTimelinePayload.errors)}`,
    );
  }
  validateEvents(value);
  return value;
}

export function sortTimelineEvents(
  events: readonly TimelineEvent[],
): TimelineEvent[] {
  return [...events].sort(
    (left, right) =>
      left.date.localeCompare(right.date) ||
      (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
  );
}

export const timelineArtifactType: ArtifactTypeEntry = defineArtifactType({
  typeId: 'timeline',
  payloadSchema: TIMELINE_PAYLOAD_SCHEMA,
  payloadSchemaVersion: 1,
  fixtures: [
    {
      title: 'Architecture Decision Timeline',
      ontology: 'architecture-decisions',
      events: [
        {
          id: 'adr-0002-schema-registry',
          date: '2026-11-14',
          title: 'Use a schema registry for artifact payloads',
          summary:
            'Artifact payloads gain versioned schemas compiled with AJV at build time.',
          status: 'accepted',
          refs: [
            {
              kind: 'file',
              ref: 'docs/adr/0002-schema-registry.md',
              path: 'docs/adr/0002-schema-registry.md',
            },
          ],
        },
        {
          id: 'adr-0001-cli-first',
          date: '2026-10-02',
          title: 'Keep artifacts CLI-generated and standalone',
          summary:
            'Every artifact is produced by the CLI and rendered without external assets.',
          status: 'superseded',
          refs: [
            {
              kind: 'file',
              ref: 'docs/adr/0001-cli-first.md',
              path: 'docs/adr/0001-cli-first.md',
            },
          ],
        },
      ],
    },
  ],
});
