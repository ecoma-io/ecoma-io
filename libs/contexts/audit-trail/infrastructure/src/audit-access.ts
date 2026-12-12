import type { AuditAccessPort } from '@workspace/audit-trail-executor';

export function createInMemoryAuditAccess(
  deniedActorIds: readonly string[] = [],
): AuditAccessPort {
  const denied = new Set<string>(deniedActorIds);
  return {
    canAccess: (actorId) => Promise.resolve(!denied.has(actorId)),
  };
}
