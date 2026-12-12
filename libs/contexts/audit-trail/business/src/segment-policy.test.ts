import { describe, expect, it } from 'vitest';
import {
  isSealDue,
  retentionDeadlineReached,
  requiresClassRollover,
  segmentMaxAgeMs,
  segmentSizeLimit,
  type OpenSegmentView,
} from './segment-policy.ts';

const openedAt = new Date('2026-01-01T00:00:00.000Z');

function view(overrides: Partial<OpenSegmentView> = {}): OpenSegmentView {
  return {
    openedAt: openedAt.toISOString(),
    retentionClass: 'financial',
    recordCount: 0,
    ...overrides,
  };
}

describe('seal-due policy', () => {
  it('seals at the size limit regardless of age', () => {
    expect(isSealDue(view({ recordCount: segmentSizeLimit }), openedAt)).toBe(
      true,
    );
    expect(
      isSealDue(view({ recordCount: segmentSizeLimit - 1 }), openedAt),
    ).toBe(false);
  });

  it('seals a non-empty segment past the age limit', () => {
    const dueDate = new Date(openedAt.getTime() + segmentMaxAgeMs);
    expect(isSealDue(view({ recordCount: 1 }), dueDate)).toBe(true);
    expect(
      isSealDue(view({ recordCount: 1 }), new Date(dueDate.getTime() - 1)),
    ).toBe(false);
  });
});

describe('class rollover policy', () => {
  it('does not roll over an empty segment', () => {
    expect(requiresClassRollover(view({ recordCount: 0 }), 'other')).toBe(
      false,
    );
  });

  it('rolls over only on a class change in a classed segment', () => {
    const classed = view({ recordCount: 1 });
    expect(requiresClassRollover(classed, 'financial')).toBe(false);
    expect(requiresClassRollover(classed, 'other')).toBe(true);
  });
});

describe('retention deadline', () => {
  it('is reached exactly at the class period after seal', () => {
    const sealedAt = '2026-01-01T00:00:00.000Z';
    const threeMonthsMs = 90 * 24 * 60 * 60 * 1000;
    const atDeadline = new Date(Date.parse(sealedAt) + threeMonthsMs);
    const before = new Date(atDeadline.getTime() - 1);
    expect(retentionDeadlineReached('other', sealedAt, atDeadline)).toBe(true);
    expect(retentionDeadlineReached('other', sealedAt, before)).toBe(false);
    expect(retentionDeadlineReached('financial', sealedAt, atDeadline)).toBe(
      false,
    );
  });
});
