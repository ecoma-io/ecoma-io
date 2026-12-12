import { describe, expect, it } from 'vitest';
import {
  deviceTrustLevels,
  isTrustedTrustLevel,
  isTrustLevelBelow,
  trustLevelRank,
} from './trust-level.ts';

describe('trust level ordering', () => {
  it('ranks the three tiers unverified, verified, managed', () => {
    expect(trustLevelRank('unverified')).toBeLessThan(
      trustLevelRank('verified'),
    );
    expect(trustLevelRank('verified')).toBeLessThan(trustLevelRank('managed'));
  });

  it('keeps the closed level list at three tiers', () => {
    expect(deviceTrustLevels).toEqual(['unverified', 'verified', 'managed']);
  });

  it('treats only verified and managed as trusted', () => {
    expect(isTrustedTrustLevel('unverified')).toBe(false);
    expect(isTrustedTrustLevel('verified')).toBe(true);
    expect(isTrustedTrustLevel('managed')).toBe(true);
  });

  it('detects a strictly lower target level', () => {
    expect(isTrustLevelBelow('managed', 'unverified')).toBe(true);
    expect(isTrustLevelBelow('verified', 'managed')).toBe(false);
    expect(isTrustLevelBelow('unverified', 'unverified')).toBe(false);
  });
});
