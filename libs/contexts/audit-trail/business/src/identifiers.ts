import { domainId, type DomainId } from '@workspace/business-primitives';

export type ChainSegmentId = DomainId<'chain-segment'>;
export type AuditRecordId = DomainId<'audit-record'>;

export function chainSegmentId(
  chainId: string,
  segmentNumber: number,
): ChainSegmentId {
  return domainId('chain-segment', `${chainId}:${segmentNumber}`);
}

export function auditRecordId(
  sourceContext: string,
  sourceEventId: string,
): AuditRecordId {
  return domainId('audit-record', `${sourceContext}:${sourceEventId}`);
}
