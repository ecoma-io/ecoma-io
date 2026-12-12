export const deviceTrustLevels = ['unverified', 'verified', 'managed'] as const;

export type DeviceTrustLevel = (typeof deviceTrustLevels)[number];

const ranks: Record<DeviceTrustLevel, number> = {
  unverified: 0,
  verified: 1,
  managed: 2,
};

export function trustLevelRank(level: DeviceTrustLevel): number {
  return ranks[level];
}

export function isTrustLevelBelow(
  from: DeviceTrustLevel,
  to: DeviceTrustLevel,
): boolean {
  return ranks[from] > ranks[to];
}

export function isTrustedTrustLevel(level: DeviceTrustLevel): boolean {
  return ranks[level] > 0;
}
