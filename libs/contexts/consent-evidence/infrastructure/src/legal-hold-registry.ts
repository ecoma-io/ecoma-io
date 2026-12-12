import type { LegalHoldPort } from '@workspace/consent-evidence-executor';

export function createInMemoryLegalHolds(
  subjects: readonly string[] = [],
  heldArtifactIds: readonly string[] = [],
): LegalHoldPort {
  const holds = new Set<string>(subjects);
  const heldIds = new Set<string>(heldArtifactIds);
  return {
    isUnderLegalHold: (subjectId) => Promise.resolve(holds.has(subjectId)),
    heldArtifactIds: (artifactIds) =>
      Promise.resolve(
        new Set([...heldIds].filter((held) => artifactIds.includes(held))),
      ),
  };
}
