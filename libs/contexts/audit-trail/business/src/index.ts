export {
  chainRecordHash,
  genesisDigest,
  recordFingerprint,
  segmentDigest,
  verifySegment,
  type ChainRecordInput,
  type ChainVerification,
  type DigestMismatchReason,
  type HashFunction,
  type RecordFingerprintInput,
  type VerifySegmentInput,
} from './chain.ts';
export {
  ChainSegment,
  type AppendAuditRecordInput,
  type ChainSegmentState,
  type ExpireChainSegmentInput,
  type OpenChainSegmentInput,
  type SealChainSegmentInput,
  type AuditRecordState,
} from './chain-segment.ts';
export { AuditTrailEvents } from './events.ts';
export {
  auditRecordId,
  chainSegmentId,
  type AuditRecordId,
  type ChainSegmentId,
} from './identifiers.ts';
export {
  retentionClasses,
  retentionPeriodMs,
  type RetentionClass,
} from './retention-class.ts';
export {
  isSealDue,
  retentionDeadlineReached,
  requiresClassRollover,
  segmentMaxAgeMs,
  segmentSizeLimit,
  type OpenSegmentView,
} from './segment-policy.ts';
export type {
  ChainSegmentRecord,
  ChainSegmentRepository,
  SealedSegmentRef,
} from './repository.ts';
