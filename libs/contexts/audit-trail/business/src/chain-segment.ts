import {
  AggregateRoot,
  domainError,
  err,
  ok,
  semanticId,
  type Result,
} from '@workspace/business-primitives';
import {
  chainRecordHash,
  recordFingerprint,
  segmentDigest,
  type HashFunction,
} from './chain.ts';
import { AuditTrailEvents } from './events.ts';
import {
  auditRecordId,
  chainSegmentId,
  type ChainSegmentId,
} from './identifiers.ts';
import { retentionClasses, type RetentionClass } from './retention-class.ts';
import { retentionDeadlineReached } from './segment-policy.ts';

export interface AuditRecordState {
  readonly recordId: string;
  readonly sourceContext: string;
  readonly sourceEventId: string;
  readonly actorId: string;
  readonly action: string;
  readonly subjectId: string;
  readonly retentionClass: RetentionClass;
  readonly occurredAt: string;
  readonly appendedAt: string;
  readonly position: number;
  readonly previousRecordHash: string;
  readonly fingerprint: string;
  readonly recordHash: string;
}

export interface ChainSegmentState {
  readonly segmentId: string;
  readonly chainId: string;
  readonly segmentNumber: number;
  readonly retentionClass: RetentionClass | null;
  readonly previousSegmentDigest: string;
  readonly digest: string | null;
  readonly sealedAt: string | null;
  readonly expiredAt: string | null;
  readonly openedAt: string;
  readonly records: readonly AuditRecordState[];
}

export interface OpenChainSegmentInput {
  readonly chainId: string;
  readonly segmentNumber: number;
  readonly previousSegmentDigest: string;
  readonly openedAt: Date;
}

export interface AppendAuditRecordInput {
  readonly eventId: string;
  readonly sourceContext: string;
  readonly sourceEventId: string;
  readonly actorId: string;
  readonly action: string;
  readonly subjectId: string;
  readonly retentionClass: RetentionClass;
  readonly occurredAt: Date;
  readonly appendedAt: Date;
}

export interface SealChainSegmentInput {
  readonly eventId: string;
  readonly sealedAt: Date;
}

export interface ExpireChainSegmentInput {
  readonly eventId: string;
  readonly expiredAt: Date;
}

export class ChainSegment extends AggregateRoot<ChainSegmentId> {
  static semanticId = semanticId('audit-trail', 'aggregate', 'audit-chain');

  readonly chainId: string;
  readonly segmentNumber: number;
  readonly previousSegmentDigest: string;
  readonly openedAt: Date;
  private _retentionClass: RetentionClass | null;
  private _digest: string | null;
  private _sealedAt: Date | null;
  private _expiredAt: Date | null;
  private _records: AuditRecordState[];

  private constructor(
    id: ChainSegmentId,
    version: number,
    chainId: string,
    segmentNumber: number,
    previousSegmentDigest: string,
    openedAt: Date,
  ) {
    super(id, version);
    this.chainId = chainId;
    this.segmentNumber = segmentNumber;
    this.previousSegmentDigest = previousSegmentDigest;
    this.openedAt = openedAt;
    this._retentionClass = null;
    this._digest = null;
    this._sealedAt = null;
    this._expiredAt = null;
    this._records = [];
  }

  static open(input: OpenChainSegmentInput): Result<ChainSegment> {
    if (input.chainId.trim().length === 0) {
      return err(
        domainError(
          'validation',
          'audit.invalid-chain',
          'A chain segment must name its chain.',
        ),
      );
    }
    if (!Number.isInteger(input.segmentNumber) || input.segmentNumber < 1) {
      return err(
        domainError(
          'validation',
          'audit.invalid-segment-number',
          'A chain segment number must be a positive integer.',
          { segmentNumber: input.segmentNumber },
        ),
      );
    }
    const segment = new ChainSegment(
      chainSegmentId(input.chainId, input.segmentNumber),
      0,
      input.chainId,
      input.segmentNumber,
      input.previousSegmentDigest,
      input.openedAt,
    );
    segment.advanceVersion();
    return ok(segment);
  }

  static reconstitute(state: ChainSegmentState, version: number): ChainSegment {
    const segment = new ChainSegment(
      chainSegmentId(state.chainId, state.segmentNumber),
      version,
      state.chainId,
      state.segmentNumber,
      state.previousSegmentDigest,
      new Date(state.openedAt),
    );
    segment._retentionClass = state.retentionClass;
    segment._digest = state.digest;
    segment._sealedAt =
      state.sealedAt === null ? null : new Date(state.sealedAt);
    segment._expiredAt =
      state.expiredAt === null ? null : new Date(state.expiredAt);
    segment._records = [...state.records];
    return segment;
  }

  get retentionClass(): RetentionClass | null {
    return this._retentionClass;
  }

  get digest(): string | null {
    return this._digest;
  }

  get sealedAt(): Date | null {
    return this._sealedAt;
  }

  get expiredAt(): Date | null {
    return this._expiredAt;
  }

  get records(): readonly AuditRecordState[] {
    return this._records;
  }

  get isOpen(): boolean {
    return this._digest === null;
  }

  get isSealed(): boolean {
    return this._digest !== null && this._expiredAt === null;
  }

  get isExpired(): boolean {
    return this._expiredAt !== null;
  }

  append(
    input: AppendAuditRecordInput,
    hash: HashFunction,
  ): Result<AuditRecordState> {
    if (!this.isOpen) {
      return err(
        domainError(
          'conflict',
          'audit.segment-not-open',
          'A chain segment only accepts records while open.',
          { segmentId: this.id },
        ),
      );
    }
    if (!retentionClasses.includes(input.retentionClass)) {
      return err(
        domainError(
          'validation',
          'audit.invalid-retention-class',
          'An audit record must carry a known retention class.',
          { retentionClass: input.retentionClass },
        ),
      );
    }
    if (
      this.retentionClass !== null &&
      this.retentionClass !== input.retentionClass
    ) {
      return err(
        domainError(
          'conflict',
          'audit.segment-mixed-class',
          'A chain segment only holds records of one retention class.',
          {
            segmentId: this.id,
            segmentClass: this.retentionClass,
            incomingClass: input.retentionClass,
          },
        ),
      );
    }
    if (
      input.sourceContext.trim().length === 0 ||
      input.sourceEventId.trim().length === 0
    ) {
      return err(
        domainError(
          'validation',
          'audit.invalid-source-event',
          'An audit record must name its source context and event.',
        ),
      );
    }
    if (input.actorId.trim().length === 0) {
      return err(
        domainError(
          'validation',
          'audit.invalid-actor',
          'An audit record must name its actor.',
        ),
      );
    }
    if (input.subjectId.trim().length === 0) {
      return err(
        domainError(
          'validation',
          'audit.invalid-subject',
          'An audit record must name its subject.',
        ),
      );
    }
    if (
      this._records.some(
        (record) =>
          record.sourceContext === input.sourceContext &&
          record.sourceEventId === input.sourceEventId,
      )
    ) {
      return err(
        domainError(
          'conflict',
          'audit.source-event-duplicated',
          'A source event is appended to the same segment only once.',
          {
            sourceContext: input.sourceContext,
            sourceEventId: input.sourceEventId,
          },
        ),
      );
    }
    const position = this._records.length + 1;
    const lastRecord = this._records.at(-1);
    const previousRecordHash =
      lastRecord === undefined
        ? this.previousSegmentDigest
        : lastRecord.recordHash;
    const occurredAt = input.occurredAt.toISOString();
    const appendedAt = input.appendedAt.toISOString();
    const fingerprintBase = {
      recordId: auditRecordId(input.sourceContext, input.sourceEventId),
      sourceContext: input.sourceContext,
      sourceEventId: input.sourceEventId,
      actorId: input.actorId,
      action: input.action,
      subjectId: input.subjectId,
      retentionClass: input.retentionClass,
      occurredAt,
      appendedAt,
      position,
      previousRecordHash,
    };
    const fingerprint = recordFingerprint(fingerprintBase);
    const recordHash = chainRecordHash(previousRecordHash, fingerprint, hash);
    const record: AuditRecordState = {
      ...fingerprintBase,
      fingerprint,
      recordHash,
    };
    this._retentionClass = input.retentionClass;
    this._records.push(record);
    this.record(
      AuditTrailEvents.auditRecordAppended,
      {
        segmentId: this.id,
        chainId: this.chainId,
        recordId: record.recordId,
        sourceContext: record.sourceContext,
        sourceEventId: record.sourceEventId,
        actorId: record.actorId,
        action: record.action,
        subjectId: record.subjectId,
        retentionClass: record.retentionClass,
        position: record.position,
        recordHash: record.recordHash,
        occurredAt,
      },
      { eventId: input.eventId, occurredAt: input.appendedAt },
    );
    return ok(record);
  }

  seal(input: SealChainSegmentInput, hash: HashFunction): Result<string> {
    if (!this.isOpen) {
      return err(
        domainError(
          'conflict',
          'audit.segment-not-open',
          'Only an open chain segment can be sealed.',
          { segmentId: this.id },
        ),
      );
    }
    const sealedAtIso = input.sealedAt.toISOString();
    const digest = segmentDigest(
      this.id,
      this.previousSegmentDigest,
      sealedAtIso,
      this._records.map((record) => record.recordHash),
      hash,
    );
    this._digest = digest;
    this._sealedAt = input.sealedAt;
    this.record(
      AuditTrailEvents.segmentSealed,
      {
        segmentId: this.id,
        chainId: this.chainId,
        digest,
        recordCount: this._records.length,
        sealedAt: sealedAtIso,
      },
      { eventId: input.eventId, occurredAt: input.sealedAt },
    );
    return ok(digest);
  }

  expire(input: ExpireChainSegmentInput): Result<void> {
    if (this.isOpen || this._sealedAt === null) {
      return err(
        domainError(
          'conflict',
          'audit.segment-not-sealed',
          'Only a sealed chain segment can expire.',
          { segmentId: this.id },
        ),
      );
    }
    if (this.isExpired) {
      return err(
        domainError(
          'conflict',
          'audit.segment-already-expired',
          'A chain segment expires only once.',
          { segmentId: this.id },
        ),
      );
    }
    if (this._retentionClass === null) {
      return err(
        domainError(
          'validation',
          'audit.segment-class-required',
          'A chain segment must carry one retention class to expire.',
          { segmentId: this.id },
        ),
      );
    }
    if (
      !retentionDeadlineReached(
        this._retentionClass,
        this._sealedAt.toISOString(),
        input.expiredAt,
      )
    ) {
      return err(
        domainError(
          'conflict',
          'audit.retention-not-reached',
          'A chain segment expires only past the retention period of its class.',
          {
            segmentId: this.id,
            retentionClass: this._retentionClass,
            sealedAt: this._sealedAt.toISOString(),
          },
        ),
      );
    }
    this._records = this._records.map((record) => ({
      recordId: record.recordId,
      sourceContext: record.sourceContext,
      sourceEventId: record.sourceEventId,
      actorId: '',
      action: '',
      subjectId: '',
      retentionClass: record.retentionClass,
      occurredAt: '',
      appendedAt: '',
      position: record.position,
      previousRecordHash: record.previousRecordHash,
      fingerprint: '',
      recordHash: record.recordHash,
    }));
    this._expiredAt = input.expiredAt;
    this.record(
      AuditTrailEvents.segmentExpired,
      {
        segmentId: this.id,
        chainId: this.chainId,
        retentionClass: this._retentionClass,
        recordCount: this._records.length,
        expiredAt: input.expiredAt.toISOString(),
      },
      { eventId: input.eventId, occurredAt: input.expiredAt },
    );
    return ok(undefined);
  }

  toState(): ChainSegmentState {
    return {
      segmentId: this.id,
      chainId: this.chainId,
      segmentNumber: this.segmentNumber,
      retentionClass: this._retentionClass,
      previousSegmentDigest: this.previousSegmentDigest,
      digest: this._digest,
      sealedAt: this._sealedAt === null ? null : this._sealedAt.toISOString(),
      expiredAt:
        this._expiredAt === null ? null : this._expiredAt.toISOString(),
      openedAt: this.openedAt.toISOString(),
      records: [...this._records],
    };
  }
}
