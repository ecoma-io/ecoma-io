import type { SubjectAccessPort } from '@workspace/consent-evidence-executor';

export interface SubjectAccessEntry {
  readonly actorId: string;
  readonly subjectId: string;
}

export function createInMemorySubjectAccess(
  entries: readonly SubjectAccessEntry[] = [],
): SubjectAccessPort {
  const granted = new Set(
    entries.map((entry) => `${entry.actorId}|${entry.subjectId}`),
  );
  return {
    canAccess: (actorId, subjectId) =>
      Promise.resolve(granted.has(`${actorId}|${subjectId}`)),
  };
}
