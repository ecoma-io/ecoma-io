import { clonePlainData, freezePlainData } from './plain-data.ts';
import type { SemanticId } from './semantic-id.ts';

export type DomainEventPayload = Readonly<Record<string, unknown>>;

export interface DomainEvent<
  P extends DomainEventPayload = DomainEventPayload,
> {
  readonly name: SemanticId;
  readonly eventId: string;
  readonly occurredAt: Date;
  readonly aggregateId: string;
  readonly aggregateVersion: number;
  readonly payload: P;
}

export interface DomainEventSpec<P extends DomainEventPayload> {
  readonly name: SemanticId;
  readonly eventId: string;
  readonly occurredAt: Date;
  readonly aggregateId: string;
  readonly aggregateVersion: number;
  readonly payload: P;
}

export interface DomainEventStamp {
  readonly eventId: string;
  readonly occurredAt: Date;
}

export function domainEvent<P extends DomainEventPayload>(
  spec: DomainEventSpec<P>,
): DomainEvent<P> {
  if (spec.eventId.trim().length === 0) {
    throw new TypeError('Domain event id must not be empty.');
  }
  if (spec.aggregateId.trim().length === 0) {
    throw new TypeError('Domain event aggregate id must not be empty.');
  }
  if (!Number.isInteger(spec.aggregateVersion) || spec.aggregateVersion < 1) {
    throw new TypeError(
      'Domain event aggregate version must be a positive integer.',
    );
  }
  if (Number.isNaN(spec.occurredAt.getTime())) {
    throw new TypeError('Domain event occurredAt must be a valid date.');
  }
  const occurredAt = new Date(spec.occurredAt.getTime());
  return Object.freeze({
    name: spec.name,
    eventId: spec.eventId,
    get occurredAt(): Date {
      return new Date(occurredAt.getTime());
    },
    aggregateId: spec.aggregateId,
    aggregateVersion: spec.aggregateVersion,
    payload: freezePlainData(clonePlainData(spec.payload)),
  });
}
