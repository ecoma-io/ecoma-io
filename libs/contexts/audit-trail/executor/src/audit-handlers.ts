import {
  domainError,
  domainEvent,
  err,
  ok,
  semanticId,
  type DomainEvent,
  type DomainEventPayload,
  type Result,
} from '@workspace/business-primitives';
import type {
  Clock,
  CommandHandler,
  DomainEventDispatcher,
  EventIdGenerator,
  UnitOfWork,
} from '@workspace/executor-primitives';
import {
  AuditTrailEvents,
  isSealDue,
  requiresClassRollover,
  ChainSegment,
  genesisDigest,
  verifySegment,
} from '@workspace/audit-trail-business';
import type {
  ChainSegmentRepository,
  AuditRecordState,
  DigestMismatchReason,
  RetentionClass,
} from '@workspace/audit-trail-business';
import type {
  AppendAuditRecordCommand,
  CryptoShredSubjectCommand,
  ExpireSealedSegmentCommand,
  SealChainSegmentCommand,
  VerifyAuditChainCommand,
} from './commands.ts';
import type {
  AnchorPort,
  AuditAccessPort,
  Hasher,
  LegalHoldPort,
  SubjectKeyPort,
} from './ports.ts';
import { boundaryError } from './ports.ts';
import { transact, type TransactionStep } from './transaction.ts';

export const uc24VerifyAuditChainSemanticId = semanticId(
  'audit-trail',
  'use-case',
  'uc24-verify-audit-chain',
);
export const uc33CryptoShredSubjectSemanticId = semanticId(
  'audit-trail',
  'use-case',
  'uc33-crypto-shred-subject',
);
export const uc50AppendAuditRecordSemanticId = semanticId(
  'audit-trail',
  'use-case',
  'uc50-append-audit-record',
);
export const uc51SealChainSegmentSemanticId = semanticId(
  'audit-trail',
  'use-case',
  'uc51-seal-chain-segment',
);
export const uc52ExpireSealedSegmentSemanticId = semanticId(
  'audit-trail',
  'use-case',
  'uc52-expire-sealed-segment',
);

export interface AppendResult {
  readonly applied: boolean;
  readonly recordId: string;
}

export interface SealResult {
  readonly sealed: boolean;
  readonly segmentId?: string;
  readonly digest?: string;
}

export interface ExpiryResult {
  readonly expired: boolean;
  readonly segmentId: string;
}

export interface VerifyChainResult {
  readonly segmentId: string;
  readonly status: 'intact' | 'broken';
  readonly reason?: DigestMismatchReason;
  readonly position?: number;
  readonly missingSourceEventKeys: readonly string[];
}

export interface ShredResult {
  readonly subjectId: string;
  readonly tombstoneRecordId: string;
}

export interface AuditTrailDeps {
  readonly chainSegments: ChainSegmentRepository;
  readonly hasher: Hasher;
  readonly anchors: AnchorPort;
  readonly subjectKeys: SubjectKeyPort;
  readonly legalHolds: LegalHoldPort;
  readonly access: AuditAccessPort;
  readonly unitOfWork: UnitOfWork;
  readonly dispatcher: DomainEventDispatcher;
  readonly clock: Clock;
  readonly eventIds: EventIdGenerator;
}

export interface AppendCoreInput {
  readonly eventId: string;
  readonly chainId: string;
  readonly sourceContext: string;
  readonly sourceEventId: string;
  readonly actorId: string;
  readonly action: string;
  readonly subjectId: string;
  readonly retentionClass: RetentionClass;
  readonly occurredAt: Date;
}

export interface AppendCoreOutcome {
  readonly applied: boolean;
  readonly recordId: string;
  readonly touched: readonly ChainSegment[];
}

export async function appendAuditRecord(
  deps: AuditTrailDeps,
  input: AppendCoreInput,
): Promise<Result<AppendCoreOutcome>> {
  const existing = await deps.chainSegments.bySourceEvent(
    input.chainId,
    input.sourceContext,
    input.sourceEventId,
  );
  if (existing !== undefined) {
    return ok({ applied: false, recordId: existing.recordId, touched: [] });
  }
  const openRecord = await deps.chainSegments.openSegmentOf(input.chainId);
  const now = deps.clock.now();
  if (openRecord === undefined) {
    const lastSealed = await deps.chainSegments.lastSealedOf(input.chainId);
    const opened = ChainSegment.open({
      chainId: input.chainId,
      segmentNumber: (lastSealed?.segmentNumber ?? 0) + 1,
      previousSegmentDigest: lastSealed?.digest ?? genesisDigest,
      openedAt: now,
    });
    if (!opened.ok) {
      return opened;
    }
    return appendTo(deps, opened.value, 0, input);
  }
  const segment = ChainSegment.reconstitute(
    openRecord.state,
    openRecord.version,
  );
  const view = {
    openedAt: openRecord.state.openedAt,
    retentionClass: openRecord.state.retentionClass,
    recordCount: openRecord.state.records.length,
  };
  if (
    requiresClassRollover(view, input.retentionClass) ||
    (segment.records.length > 0 && isSealDue(view, now))
  ) {
    const sealed = segment.seal(
      { eventId: deps.eventIds(), sealedAt: now },
      (value) => deps.hasher.hash(value),
    );
    if (!sealed.ok) {
      return sealed;
    }
    const saved = await deps.chainSegments.save(segment, openRecord.version);
    if (!saved.ok) {
      return saved;
    }
    const anchored = await deps.anchors.write(segment.id, sealed.value);
    if (!anchored.ok) {
      return anchored;
    }
    const lastSealed = await deps.chainSegments.lastSealedOf(input.chainId);
    const opened = ChainSegment.open({
      chainId: input.chainId,
      segmentNumber: (lastSealed?.segmentNumber ?? 0) + 1,
      previousSegmentDigest: lastSealed?.digest ?? genesisDigest,
      openedAt: now,
    });
    if (!opened.ok) {
      return opened;
    }
    const appended = await appendTo(deps, opened.value, 0, input);
    if (!appended.ok) {
      return appended;
    }
    return ok({
      applied: appended.value.applied,
      recordId: appended.value.recordId,
      touched: [segment, ...appended.value.touched],
    });
  }
  return appendTo(deps, segment, openRecord.version, input);
}

async function appendTo(
  deps: AuditTrailDeps,
  segment: ChainSegment,
  expectedVersion: number,
  input: AppendCoreInput,
): Promise<Result<AppendCoreOutcome>> {
  const appended = segment.append(
    {
      eventId: input.eventId,
      sourceContext: input.sourceContext,
      sourceEventId: input.sourceEventId,
      actorId: input.actorId,
      action: input.action,
      subjectId: input.subjectId,
      retentionClass: input.retentionClass,
      occurredAt: input.occurredAt,
      appendedAt: deps.clock.now(),
    },
    (value) => deps.hasher.hash(value),
  );
  if (!appended.ok) {
    return appended;
  }
  const saved = await deps.chainSegments.save(segment, expectedVersion);
  if (!saved.ok) {
    return saved;
  }
  return ok({
    applied: true,
    recordId: appended.value.recordId,
    touched: [segment],
  });
}

function clearanceError(): Result<never> {
  return err(
    domainError(
      'validation',
      'audit.invalid-clearance',
      'A one-way erasure command must carry a legal clearance reference.',
    ),
  );
}

function signal(
  deps: AuditTrailDeps,
  spec: {
    readonly eventId: string;
    readonly aggregateId: string;
    readonly aggregateVersion: number;
    readonly payload: DomainEventPayload;
    readonly name: typeof AuditTrailEvents.auditChainBroken;
  },
): DomainEvent {
  return domainEvent({
    name: spec.name,
    eventId: spec.eventId,
    occurredAt: deps.clock.now(),
    aggregateId: spec.aggregateId,
    aggregateVersion: spec.aggregateVersion,
    payload: spec.payload,
  });
}

export function createAppendAuditRecordHandler(
  deps: AuditTrailDeps,
): CommandHandler<AppendAuditRecordCommand, AppendResult> {
  return {
    handle: async (command) => {
      return transact<AppendResult>(
        deps.unitOfWork,
        deps.dispatcher,
        async (): Promise<TransactionStep<AppendResult>> => {
          const outcome = await appendAuditRecord(deps, {
            eventId: command.eventId,
            chainId: command.chainId,
            sourceContext: command.sourceContext,
            sourceEventId: command.sourceEventId,
            actorId: command.actorId,
            action: command.action,
            subjectId: command.subjectId,
            retentionClass: command.retentionClass,
            occurredAt: new Date(command.occurredAt),
          });
          if (!outcome.ok) {
            return { outcome, touched: [] };
          }
          return {
            outcome: ok({
              applied: outcome.value.applied,
              recordId: outcome.value.recordId,
            }),
            touched: outcome.value.touched,
          };
        },
      );
    },
  };
}

export function createSealChainSegmentHandler(
  deps: AuditTrailDeps,
): CommandHandler<SealChainSegmentCommand, SealResult> {
  return {
    handle: async (command) => {
      return transact<SealResult>(
        deps.unitOfWork,
        deps.dispatcher,
        async (): Promise<TransactionStep<SealResult>> => {
          const openRecord = await deps.chainSegments.openSegmentOf(
            command.chainId,
          );
          if (openRecord === undefined) {
            return { outcome: ok({ sealed: false }), touched: [] };
          }
          const segment = ChainSegment.reconstitute(
            openRecord.state,
            openRecord.version,
          );
          const view = {
            openedAt: openRecord.state.openedAt,
            retentionClass: openRecord.state.retentionClass,
            recordCount: openRecord.state.records.length,
          };
          if (!isSealDue(view, deps.clock.now())) {
            return {
              outcome: err(
                domainError(
                  'conflict',
                  'audit.seal-not-due',
                  'A chain segment seals only when its size or age policy is due.',
                  { segmentId: openRecord.state.segmentId },
                ),
              ),
              touched: [],
            };
          }
          const sealed = segment.seal(
            { eventId: command.eventId, sealedAt: deps.clock.now() },
            (value) => deps.hasher.hash(value),
          );
          if (!sealed.ok) {
            return { outcome: sealed, touched: [] };
          }
          const saved = await deps.chainSegments.save(
            segment,
            openRecord.version,
          );
          if (!saved.ok) {
            return { outcome: saved, touched: [] };
          }
          const anchored = await deps.anchors.write(segment.id, sealed.value);
          if (!anchored.ok) {
            return { outcome: anchored, touched: [] };
          }
          return {
            outcome: ok({
              sealed: true,
              segmentId: segment.id,
              digest: sealed.value,
            }),
            touched: [segment],
          };
        },
      );
    },
  };
}

export function createExpireSealedSegmentHandler(
  deps: AuditTrailDeps,
): CommandHandler<ExpireSealedSegmentCommand, ExpiryResult> {
  return {
    handle: async (command) => {
      return transact<ExpiryResult>(
        deps.unitOfWork,
        deps.dispatcher,
        async (): Promise<TransactionStep<ExpiryResult>> => {
          if (command.legalClearance.trim().length === 0) {
            return { outcome: clearanceError(), touched: [] };
          }
          const record = await deps.chainSegments.bySegmentId(
            command.segmentId,
          );
          if (record === undefined) {
            return {
              outcome: err(
                domainError(
                  'not-found',
                  'audit.segment-not-found',
                  'The chain segment to expire does not exist.',
                  { segmentId: command.segmentId },
                ),
              ),
              touched: [],
            };
          }
          const segment = ChainSegment.reconstitute(
            record.state,
            record.version,
          );
          const subjectIds = [
            ...new Set(
              segment.records
                .map((entry) => entry.subjectId)
                .filter((subjectId) => subjectId.length > 0),
            ),
          ];
          for (const subjectId of subjectIds) {
            if (await deps.legalHolds.isUnderLegalHold(subjectId)) {
              return {
                outcome: ok({ expired: false, segmentId: segment.id }),
                touched: [],
              };
            }
          }
          const expired = segment.expire({
            eventId: command.eventId,
            expiredAt: deps.clock.now(),
          });
          if (!expired.ok) {
            return { outcome: expired, touched: [] };
          }
          const saved = await deps.chainSegments.save(segment, record.version);
          if (!saved.ok) {
            return { outcome: saved, touched: [] };
          }
          return {
            outcome: ok({ expired: true, segmentId: segment.id }),
            touched: [segment],
          };
        },
      );
    },
  };
}

export function createVerifyAuditChainHandler(
  deps: AuditTrailDeps,
): CommandHandler<VerifyAuditChainCommand, VerifyChainResult> {
  return {
    handle: async (command) => {
      let signals: DomainEvent[] = [];
      const outcome = await deps.unitOfWork.withTransaction(async () => {
        if (command.actorId.trim().length === 0) {
          return err(
            domainError(
              'validation',
              'audit.invalid-actor',
              'A chain verification must name its actor.',
            ),
          );
        }
        const record = await deps.chainSegments.bySegmentId(command.segmentId);
        if (record === undefined) {
          return err(
            domainError(
              'not-found',
              'audit.segment-not-found',
              'The chain segment to verify does not exist.',
              { segmentId: command.segmentId },
            ),
          );
        }
        const state = record.state;
        if (!(await deps.access.canAccess(command.actorId, state.chainId))) {
          return err(
            boundaryError(
              'boundary.access-denied',
              'The actor may not verify this chain.',
              { chainId: state.chainId },
            ),
          );
        }

        const anchorDigest = await deps.anchors.digestOf(command.segmentId);
        const verification = verifySegment({
          segmentId: state.segmentId,
          previousSegmentDigest: state.previousSegmentDigest,
          retentionClass: state.retentionClass,
          digest: state.digest,
          sealedAt: state.sealedAt,
          expiredAt: state.expiredAt,
          anchorDigest,
          records: state.records,
          hash: (value) => deps.hasher.hash(value),
        });
        signals = [];
        if (verification.status === 'broken') {
          signals.push(
            signal(deps, {
              name: AuditTrailEvents.auditChainBroken,
              eventId: command.eventId,
              aggregateId: state.segmentId,
              aggregateVersion: record.version,
              payload: {
                segmentId: state.segmentId,
                chainId: state.chainId,
                reason: verification.reason,
                position: verification.position,
              },
            }),
          );
        }
        const appendedKeys = new Set(
          state.records
            .filter((entry) => entry.sourceEventId.length > 0)
            .map((entry) => `${entry.sourceContext}:${entry.sourceEventId}`),
        );
        const missingSourceEventKeys =
          command.expectedSegmentSourceEventKeys.filter(
            (key) => !appendedKeys.has(key),
          );
        if (missingSourceEventKeys.length > 0) {
          signals.push(
            domainEvent({
              name: AuditTrailEvents.auditCompletenessDrift,
              eventId: deps.eventIds(),
              occurredAt: deps.clock.now(),
              aggregateId: state.segmentId,
              aggregateVersion: record.version,
              payload: {
                segmentId: state.segmentId,
                chainId: state.chainId,
                window: state.segmentId,
                missingSourceEventKeys,
              },
            }),
          );
        }
        return ok({
          segmentId: state.segmentId,
          status: verification.status,
          reason: verification.reason,
          position: verification.position,
          missingSourceEventKeys,
        });
      });
      if (outcome.ok && signals.length > 0) {
        await deps.dispatcher.dispatch(signals);
      }
      return outcome;
    },
  };
}

export function createCryptoShredSubjectHandler(
  deps: AuditTrailDeps,
): CommandHandler<CryptoShredSubjectCommand, ShredResult> {
  return {
    handle: async (command) => {
      if (command.legalClearance.trim().length === 0) {
        return clearanceError();
      }
      const outcome = await transact<AppendCoreOutcome>(
        deps.unitOfWork,
        deps.dispatcher,
        async (): Promise<TransactionStep<AppendCoreOutcome>> => {
          const appended = await appendAuditRecord(deps, {
            eventId: command.eventId,
            chainId: command.chainId,
            sourceContext: 'audit-trail',
            sourceEventId: command.eventId,
            actorId: command.actorId,
            action: 'crypto-shred-subject',
            subjectId: command.subjectId,
            retentionClass: 'security',
            occurredAt: deps.clock.now(),
          });
          if (!appended.ok) {
            return { outcome: appended, touched: [] };
          }
          return { outcome: appended, touched: appended.value.touched };
        },
      );
      if (!outcome.ok) {
        return outcome;
      }
      await deps.subjectKeys.dropKey(command.subjectId);
      await deps.dispatcher.dispatch([
        signal(deps, {
          name: AuditTrailEvents.subjectErased,
          eventId: deps.eventIds(),
          aggregateId: command.subjectId,
          aggregateVersion: 1,
          payload: {
            subjectId: command.subjectId,
            chainId: command.chainId,
            tombstoneRecordId: outcome.value.recordId,
          },
        }),
      ]);
      return ok({
        subjectId: command.subjectId,
        tombstoneRecordId: outcome.value.recordId,
      });
    },
  };
}

export type { AuditRecordState };
