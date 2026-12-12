import type { OrgAuthorityPort } from '@workspace/device-executor';

export interface OrgAuthorityEntry {
  readonly actorId: string;
  readonly subjectId: string;
}

export function createInMemoryOrgAuthorities(
  entries: readonly OrgAuthorityEntry[] = [],
): OrgAuthorityPort {
  const grants = new Set(
    entries.map((entry) => `${entry.actorId}→${entry.subjectId}`),
  );
  return {
    canProvision: (actorId, subjectId) =>
      Promise.resolve(grants.has(`${actorId}→${subjectId}`)),
  };
}
