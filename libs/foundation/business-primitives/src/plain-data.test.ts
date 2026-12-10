import { describe, expect, it } from 'vitest';
import {
  clonePlainData,
  freezePlainData,
  plainDataEqual,
} from './plain-data.ts';

describe('clonePlainData', () => {
  it('deep-clones objects, arrays and dates', () => {
    const source = {
      nested: { count: 1 },
      list: [{ at: new Date('2026-01-01T00:00:00.000Z') }],
    };
    const clone = clonePlainData(source);

    expect(clone).toEqual(source);
    expect(clone).not.toBe(source);
    expect(clone.nested).not.toBe(source.nested);
    expect(clone.list[0]?.at).not.toBe(source.list[0]?.at);
  });

  it('rejects non-plain objects, functions and cycles', () => {
    expect(() => clonePlainData(new Map<string, string>())).toThrow(TypeError);
    expect(() => clonePlainData({ handler: () => undefined })).toThrow(
      TypeError,
    );
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(() => clonePlainData(cycle)).toThrow(TypeError);
  });
});

describe('freezePlainData', () => {
  it('freezes every nested plain object and array', () => {
    const value = freezePlainData({ nested: { list: [1, 2] } });

    expect(Object.isFrozen(value)).toBe(true);
    expect(Object.isFrozen(value.nested)).toBe(true);
    expect(Object.isFrozen(value.nested.list)).toBe(true);
  });

  it('freezes dates against mutator methods', () => {
    const value = freezePlainData({
      at: new Date('2026-01-01T00:00:00.000Z'),
    });

    expect(Object.isFrozen(value.at)).toBe(true);
    expect(() => value.at.setTime(0)).toThrow(TypeError);
    expect(() => value.at.setUTCFullYear(2030)).toThrow(TypeError);
    expect(value.at.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('does not freeze the caller date instance in place', () => {
    const at = new Date('2026-01-01T00:00:00.000Z');
    const value = freezePlainData({ at });

    at.setUTCFullYear(2030);
    expect(value.at.toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(value.at).not.toBe(at);
  });
});

describe('plainDataEqual', () => {
  it('compares dates by instant and numbers including NaN', () => {
    expect(
      plainDataEqual(
        new Date('2026-01-01T00:00:00.000Z'),
        new Date('2026-01-01T00:00:00.000Z'),
      ),
    ).toBe(true);
    expect(plainDataEqual(Number.NaN, Number.NaN)).toBe(true);
    expect(plainDataEqual(1, 2)).toBe(false);
  });

  it('ignores key order and compares nested arrays by position', () => {
    expect(plainDataEqual({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
    expect(plainDataEqual([1, 2], [2, 1])).toBe(false);
    expect(plainDataEqual([1, { a: 2 }], [1, { a: 2 }])).toBe(true);
  });

  it('rejects structurally different data', () => {
    expect(plainDataEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(plainDataEqual({ a: 1 }, { b: 1 })).toBe(false);
    expect(plainDataEqual(new Date(0), {})).toBe(false);
  });
});
