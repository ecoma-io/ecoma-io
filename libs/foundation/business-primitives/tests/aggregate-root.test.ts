import { describe, expect, it } from 'vitest';
import { AggregateRoot } from '../src/aggregate-root.ts';
import { semanticId } from '../src/semantic-id.ts';

const incremented = semanticId('test', 'domain-event', 'counter-incremented');

interface Stamp {
  readonly eventId: string;
  readonly occurredAt: Date;
}

class Counter extends AggregateRoot {
  value: number;

  constructor(id: string, version = 0, value = 0) {
    super(id, version);
    this.value = value;
  }

  increment(by: number, stamp: Stamp): void {
    this.value += by;
    this.record(incremented, { by }, stamp);
  }

  incrementSilently(by: number): void {
    this.value += by;
    this.advanceVersion();
  }
}

describe('AggregateRoot', () => {
  it('starts at version zero and records an event on change', () => {
    const counter = new Counter('counter:1');
    counter.increment(1, {
      eventId: 'event-1',
      occurredAt: new Date('2026-01-01T00:00:00.000Z'),
    });

    expect(counter.version).toBe(1);
    expect(counter.value).toBe(1);

    const events = counter.peekDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      name: incremented,
      eventId: 'event-1',
      aggregateId: 'counter:1',
      aggregateVersion: 1,
      payload: { by: 1 },
    });
  });

  it('advances the version once per recorded event and keeps payload immutable', () => {
    const counter = new Counter('counter:1', 5);
    counter.increment(1, {
      eventId: 'event-1',
      occurredAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    counter.increment(2, {
      eventId: 'event-2',
      occurredAt: new Date('2026-01-01T00:00:01.000Z'),
    });

    expect(counter.version).toBe(7);
    expect(
      counter.peekDomainEvents().map((event) => event.aggregateVersion),
    ).toEqual([6, 7]);
    expect(Object.isFrozen(counter.peekDomainEvents()[0])).toBe(true);
    expect(Object.isFrozen(counter.peekDomainEvents()[0]?.payload)).toBe(true);
  });

  it('keeps recorded events until they are pulled', () => {
    const counter = new Counter('counter:1');
    counter.increment(1, {
      eventId: 'event-1',
      occurredAt: new Date('2026-01-01T00:00:00.000Z'),
    });

    expect(counter.peekDomainEvents()).toHaveLength(1);
    expect(counter.pullDomainEvents()).toHaveLength(1);
    expect(counter.peekDomainEvents()).toHaveLength(0);
    expect(counter.pullDomainEvents()).toHaveLength(0);
    expect(counter.version).toBe(1);
  });

  it('copies the event timestamp away from the caller date', () => {
    const occurredAt = new Date('2026-01-01T00:00:00.000Z');
    const counter = new Counter('counter:1');
    counter.increment(1, { eventId: 'event-1', occurredAt });
    occurredAt.setUTCFullYear(2030);

    expect(counter.peekDomainEvents()[0]?.occurredAt.toISOString()).toBe(
      '2026-01-01T00:00:00.000Z',
    );
  });

  it('rejects a negative or fractional version', () => {
    expect(() => new Counter('counter:1', -1)).toThrow(TypeError);
    expect(() => new Counter('counter:1', 1.5)).toThrow(TypeError);
  });

  it('advances the version for a mutation that records no event', () => {
    const counter = new Counter('counter:1', 0, 0);
    counter.incrementSilently(3);

    expect(counter.version).toBe(1);
    expect(counter.peekDomainEvents()).toHaveLength(0);
  });

  it('numbers a later event from the version of a silent mutation', () => {
    const counter = new Counter('counter:1');
    counter.incrementSilently(1);
    counter.increment(1, {
      eventId: 'event-1',
      occurredAt: new Date('2026-01-01T00:00:00.000Z'),
    });

    expect(counter.version).toBe(2);
    expect(counter.peekDomainEvents()[0]?.aggregateVersion).toBe(2);
  });
});
