import { semanticId } from '@workspace/business-primitives';

export const AuditTrailEvents = {
  auditRecordAppended: semanticId(
    'audit-trail',
    'domain-event',
    'audit-record-appended',
  ),
  segmentSealed: semanticId('audit-trail', 'domain-event', 'segment-sealed'),
  segmentExpired: semanticId('audit-trail', 'domain-event', 'segment-expired'),
  subjectErased: semanticId('audit-trail', 'domain-event', 'subject-erased'),
  auditChainBroken: semanticId(
    'audit-trail',
    'domain-event',
    'audit-chain-broken',
  ),
  auditCompletenessDrift: semanticId(
    'audit-trail',
    'domain-event',
    'audit-completeness-drift',
  ),
} as const;
