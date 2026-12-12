import type { LegalHoldPort } from '@workspace/audit-trail-executor';

export function createInMemoryLegalHolds(
  subjects: readonly string[] = [],
): LegalHoldPort {
  const held = new Set<string>(subjects);
  return {
    isUnderLegalHold: (subjectId) => Promise.resolve(held.has(subjectId)),
  };
}
