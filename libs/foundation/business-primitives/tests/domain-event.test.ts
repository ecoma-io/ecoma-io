import { describe, expect, it } from 'vitest';
import { domainEvent } from '../src/domain-event.ts';
import { semanticId } from '../src/semantic-id.ts';

const issued = semanticId('test', 'domain-event', 'challenge-issued');
const occurredAt = new Date('2026-01-01T00:00:00.000Z');

const validSpec = {
  name: issued,
  eventId: 'event-1',
  occurredAt,
  aggregateId: 'challenge:1',
  aggregateVersion: 1,
  payload: { attemptsLeft: 3 },
};

describe('domainEvent', () => {
  it('creates a frozen event with a copied timestamp and frozen payload', () => {
    const event = domainEvent(validSpec);

    expect(event).toEqual({
      ...validSpec,
      occurredAt: new Date('2026-01-01T00:00:00.000Z'),
      payload: { attemptsLeft: 3 },
    });
    expect(Object.isFrozen(event)).toBe(true);
    expect(Object.isFrozen(event.payload)).toBe(true);
    expect(event.occurredAt).not.toBe(occurredAt);
  });

  it('returns a defensive copy of its timestamp on every read', () => {
    const event = domainEvent(validSpec);
    const read = event.occurredAt;
    read.setUTCFullYear(2030);

    expect(event.occurredAt.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('freezes dates inside the payload against mutator methods', () => {
    const event = domainEvent({
      ...validSpec,
      payload: { at: new Date('2026-01-01T00:00:00.000Z') },
    });

    expect(() => event.payload.at.setTime(0)).toThrow(TypeError);
    expect(event.payload.at.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('rejects an empty event id or aggregate id', () => {
    expect(() => domainEvent({ ...validSpec, eventId: ' ' })).toThrow(
      TypeError,
    );
    expect(() => domainEvent({ ...validSpec, aggregateId: '' })).toThrow(
      TypeError,
    );
  });

  it('rejects a version below one or a fractional version', () => {
    expect(() => domainEvent({ ...validSpec, aggregateVersion: 0 })).toThrow(
      TypeError,
    );
    expect(() => domainEvent({ ...validSpec, aggregateVersion: 1.2 })).toThrow(
      TypeError,
    );
  });

  it('rejects an invalid timestamp', () => {
    expect(() =>
      domainEvent({ ...validSpec, occurredAt: new Date(Number.NaN) }),
    ).toThrow(TypeError);
  });
});
