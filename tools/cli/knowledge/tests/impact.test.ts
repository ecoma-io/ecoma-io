import { describe, expect, it } from 'vitest';
import type { ImpactReport } from '@workspace/knowledge-model';
import { shouldFailImpact } from '../src/impact.ts';

function report(overrides: Partial<ImpactReport> = {}): ImpactReport {
  return {
    changed: [],
    affected: [],
    mustUpdate: [],
    mustReview: [],
    mustReverify: [],
    notPropagated: [],
    unaffected: [],
    unknown: [],
    outcomes: {},
    tiers: {},
    ...overrides,
  };
}

describe('shouldFailImpact', () => {
  it('passes everything when no gate flag is set', () => {
    const subject = report({ unknown: ['unmapped/file.ts'] });

    expect(
      shouldFailImpact(subject, { failOnImpact: false, reviewScoped: false }),
    ).toBe(false);
  });

  it('fails on every category under fail-on-impact', () => {
    expect(
      shouldFailImpact(report({ unknown: ['unmapped/file.ts'] }), {
        failOnImpact: true,
        reviewScoped: false,
      }),
    ).toBe(true);
    expect(
      shouldFailImpact(report({ mustReview: ['identity:invariant:lock'] }), {
        failOnImpact: true,
        reviewScoped: false,
      }),
    ).toBe(true);
    expect(
      shouldFailImpact(report({ mustReverify: ['identity:use-case:signup'] }), {
        failOnImpact: true,
        reviewScoped: false,
      }),
    ).toBe(true);
  });

  it('ignores unknown paths in review-scoped mode', () => {
    const subject = report({ unknown: ['unmapped/file.ts'] });

    expect(
      shouldFailImpact(subject, { failOnImpact: false, reviewScoped: true }),
    ).toBe(false);
  });

  it('fails on reviewable and reverifiable artifacts in review-scoped mode', () => {
    expect(
      shouldFailImpact(report({ mustReview: ['identity:invariant:lock'] }), {
        failOnImpact: false,
        reviewScoped: true,
      }),
    ).toBe(true);
    expect(
      shouldFailImpact(report({ mustReverify: ['identity:use-case:signup'] }), {
        failOnImpact: false,
        reviewScoped: true,
      }),
    ).toBe(true);
  });

  it('keeps fail-on-impact as the stricter gate when both flags are set', () => {
    const subject = report({ unknown: ['unmapped/file.ts'] });

    expect(
      shouldFailImpact(subject, { failOnImpact: true, reviewScoped: true }),
    ).toBe(true);
  });

  it('passes a clean report under any flag combination', () => {
    const subject = report();

    expect(
      shouldFailImpact(subject, { failOnImpact: true, reviewScoped: true }),
    ).toBe(false);
  });

  it('passes review-scoped when every flagged artifact carries its exemption', () => {
    expect(
      shouldFailImpact(
        report({
          mustReview: ['identity:invariant:lock'],
          mustReverify: ['identity:verification:otp-spec'],
        }),
        {
          failOnImpact: false,
          reviewScoped: true,
          ownedIds: new Set(['identity:invariant:lock']),
          reverifiedIds: new Set(['identity:verification:otp-spec']),
        },
      ),
    ).toBe(false);
  });

  it('fails review-scoped when a flagged artifact lacks its exemption', () => {
    expect(
      shouldFailImpact(
        report({
          mustReview: ['identity:invariant:lock'],
          mustReverify: ['identity:verification:otp-spec'],
        }),
        {
          failOnImpact: false,
          reviewScoped: true,
          ownedIds: new Set(['identity:invariant:lock']),
          reverifiedIds: new Set<string>(),
        },
      ),
    ).toBe(true);
    expect(
      shouldFailImpact(
        report({
          mustReview: ['identity:invariant:lock'],
          mustReverify: ['identity:verification:otp-spec'],
        }),
        {
          failOnImpact: false,
          reviewScoped: true,
          ownedIds: new Set<string>(),
          reverifiedIds: new Set(['identity:verification:otp-spec']),
        },
      ),
    ).toBe(true);
  });

  it('keeps fail-on-impact strict even with exemptions present', () => {
    expect(
      shouldFailImpact(report({ mustReview: ['identity:invariant:lock'] }), {
        failOnImpact: true,
        reviewScoped: true,
        ownedIds: new Set(['identity:invariant:lock']),
        reverifiedIds: new Set(['identity:invariant:lock']),
      }),
    ).toBe(true);
  });
});
