import type { Command } from '@workspace/executor-primitives';
import type { RetentionClass } from '@workspace/audit-trail-business';

export interface AppendAuditRecordCommand extends Command {
  readonly name: 'append-audit-record';
  readonly eventId: string;
  readonly chainId: string;
  readonly sourceContext: string;
  readonly sourceEventId: string;
  readonly actorId: string;
  readonly action: string;
  readonly subjectId: string;
  readonly retentionClass: RetentionClass;
  readonly occurredAt: string;
}

export interface SealChainSegmentCommand extends Command {
  readonly name: 'seal-chain-segment';
  readonly eventId: string;
  readonly chainId: string;
}

export interface ExpireSealedSegmentCommand extends Command {
  readonly name: 'expire-sealed-segment';
  readonly eventId: string;
  readonly segmentId: string;
  readonly legalClearance: string;
}

export interface VerifyAuditChainCommand extends Command {
  readonly name: 'verify-audit-chain';
  readonly eventId: string;
  readonly actorId: string;
  readonly segmentId: string;
  readonly expectedSegmentSourceEventKeys: readonly string[];
}

export interface CryptoShredSubjectCommand extends Command {
  readonly name: 'crypto-shred-subject';
  readonly eventId: string;
  readonly chainId: string;
  readonly actorId: string;
  readonly subjectId: string;
  readonly legalClearance: string;
}
