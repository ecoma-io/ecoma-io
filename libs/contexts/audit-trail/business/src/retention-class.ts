export const retentionClasses = [
  'financial',
  'operational',
  'security',
  'other',
] as const;
export type RetentionClass = (typeof retentionClasses)[number];

const dayMs = 24 * 60 * 60 * 1000;

export const retentionPeriodMs: Record<RetentionClass, number> = {
  financial: 10 * 365 * dayMs,
  operational: 5 * 365 * dayMs,
  security: 365 * dayMs,
  other: 90 * dayMs,
};
