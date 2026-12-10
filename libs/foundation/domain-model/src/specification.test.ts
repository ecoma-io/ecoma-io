import { describe, expect, it } from 'vitest';
import { and, not, or, specification } from './specification.ts';

describe('specification', () => {
  const positive = specification<number>((candidate) => candidate > 0);
  const even = specification<number>((candidate) => candidate % 2 === 0);

  it('evaluates a predicate', () => {
    expect(positive.isSatisfiedBy(1)).toBe(true);
    expect(positive.isSatisfiedBy(-1)).toBe(false);
  });

  it('composes with and, or and not', () => {
    expect(and(positive, even).isSatisfiedBy(2)).toBe(true);
    expect(and(positive, even).isSatisfiedBy(3)).toBe(false);
    expect(or(positive, even).isSatisfiedBy(-2)).toBe(true);
    expect(or(positive, even).isSatisfiedBy(-3)).toBe(false);
    expect(not(positive).isSatisfiedBy(-1)).toBe(true);
  });
});
