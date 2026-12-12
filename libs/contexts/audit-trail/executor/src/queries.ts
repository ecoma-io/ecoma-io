import { semanticId } from '@workspace/business-primitives';
import type { Query } from '@workspace/executor-primitives';

export const readAuditTrailSemanticId = semanticId(
  'audit-trail',
  'query',
  'read-audit-trail',
);
export const listAuditRecordsBySubjectSemanticId = semanticId(
  'audit-trail',
  'query',
  'list-audit-records-by-subject',
);

export interface ReadAuditTrailQuery extends Query {
  readonly name: 'read-audit-trail';
  readonly eventId: string;
  readonly actorId: string;
  readonly chainId: string;
}

export interface AuditRecordView {
  readonly recordId: string;
  readonly sourceContext: string;
  readonly sourceEventId: string;
  readonly actorId: string;
  readonly action: string;
  readonly subjectId: string;
  readonly retentionClass: string;
  readonly occurredAt: string;
  readonly appendedAt: string;
  readonly position: number;
}

export interface ChainSegmentView {
  readonly segmentId: string;
  readonly retentionClass: string | null;
  readonly sealedAt: string | null;
  readonly expiredAt: string | null;
  readonly recordCount: number;
  readonly records: readonly AuditRecordView[];
}

export interface AuditTrailView {
  readonly chainId: string;
  readonly segments: readonly ChainSegmentView[];
}

export interface ListAuditRecordsBySubjectQuery extends Query {
  readonly name: 'list-audit-records-by-subject';
  readonly eventId: string;
  readonly actorId: string;
  readonly chainId: string;
  readonly subjectId: string;
}

export interface AuditRecordStatement {
  readonly subjectId: string;
  readonly records: readonly AuditRecordView[];
}
