import { describe, expect, it } from 'vitest';
import { ValueObject } from '../src/value-object.ts';

class Money extends ValueObject<{ amount: number; currency: string }> {
  constructor(amount: number, currency: string) {
    super({ amount, currency });
  }
}

class Weight extends ValueObject<{ amount: number; currency: string }> {
  constructor(amount: number, currency: string) {
    super({ amount, currency });
  }
}

class Tagged extends ValueObject<{ tags: string[]; at: Date }> {
  constructor(tags: string[], at: Date) {
    super({ tags, at });
  }
}

describe('ValueObject', () => {
  it('compares values structurally within the same type', () => {
    expect(new Money(10, 'USD').equals(new Money(10, 'USD'))).toBe(true);
    expect(new Money(10, 'USD').equals(new Money(10, 'EUR'))).toBe(false);
  });

  it('does not compare equal across value object types', () => {
    expect(new Money(10, 'USD').equals(new Weight(10, 'USD'))).toBe(false);
  });

  it('does not compare equal to arbitrary values', () => {
    expect(new Money(10, 'USD').equals({ amount: 10, currency: 'USD' })).toBe(
      false,
    );
    expect(new Money(10, 'USD').equals(null)).toBe(false);
  });

  it('isolates its state from the constructor input and toObject output', () => {
    const tags = ['a', 'b'];
    const tagged = new Tagged(tags, new Date('2026-01-01T00:00:00.000Z'));
    tags.push('c');

    const copy = tagged.toObject();
    copy.tags.push('d');
    copy.at.setUTCFullYear(2030);

    expect(
      tagged.equals(
        new Tagged(['a', 'b'], new Date('2026-01-01T00:00:00.000Z')),
      ),
    ).toBe(true);
    expect(Object.isFrozen(copy)).toBe(false);
    expect(Object.isFrozen(tagged.toObject())).toBe(false);
  });

  it('compares dates by instant and arrays by position', () => {
    expect(
      new Tagged(['a'], new Date('2026-01-01T00:00:00.000Z')).equals(
        new Tagged(['a'], new Date('2026-01-01T00:00:00.000Z')),
      ),
    ).toBe(true);
    expect(
      new Tagged(['a', 'b'], new Date('2026-01-01T00:00:00.000Z')).equals(
        new Tagged(['b', 'a'], new Date('2026-01-01T00:00:00.000Z')),
      ),
    ).toBe(false);
  });

  it('rejects props that are not plain data', () => {
    expect(
      () =>
        new (class Broken extends ValueObject<{ map: Map<string, string> }> {
          constructor() {
            super({ map: new Map() });
          }
        })(),
    ).toThrow(TypeError);
  });
});
