import {
  domainEvent,
  type DomainEvent,
  type DomainEventPayload,
  type DomainEventStamp,
} from './domain-event.ts';
import { Entity } from './entity.ts';
import type { SemanticId } from './semantic-id.ts';

export abstract class AggregateRoot<
  Id extends string = string,
> extends Entity<Id> {
  readonly #events: DomainEvent[] = [];
  #version: number;

  protected constructor(id: Id, version = 0) {
    super(id);
    if (!Number.isInteger(version) || version < 0) {
      throw new TypeError('Aggregate version must be a non-negative integer.');
    }
    this.#version = version;
  }

  get version(): number {
    return this.#version;
  }

  protected advanceVersion(): number {
    this.#version += 1;
    return this.#version;
  }

  protected record<P extends DomainEventPayload>(
    name: SemanticId,
    payload: P,
    stamp: DomainEventStamp,
  ): DomainEvent<P> {
    const event = domainEvent({
      name,
      eventId: stamp.eventId,
      occurredAt: stamp.occurredAt,
      aggregateId: this.id,
      aggregateVersion: this.advanceVersion(),
      payload,
    });
    this.#events.push(event);
    return event;
  }

  peekDomainEvents(): readonly DomainEvent[] {
    return [...this.#events];
  }

  pullDomainEvents(): readonly DomainEvent[] {
    return this.#events.splice(0, this.#events.length);
  }
}
