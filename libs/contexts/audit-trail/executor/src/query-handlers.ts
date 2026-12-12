import {
  domainError,
  err,
  ok,
  semanticId,
  type Result,
} from '@workspace/business-primitives';
import type { AuditRecordState } from '@workspace/audit-trail-business';
import type {
  AuditRecordStatement,
  AuditRecordView,
  AuditTrailView,
  ListAuditRecordsBySubjectQuery,
  ReadAuditTrailQuery,
} from './queries.ts';
import { appendAuditRecord, type AuditTrailDeps } from './audit-handlers.ts';
import { boundaryError } from './ports.ts';
import { transact, type TransactionStep } from './transaction.ts';

export const uc31ReadAuditTrailSemanticId = semanticId(
  'audit-trail',
  'use-case',
  'uc31-read-audit-trail',
);
export const uc32ListAuditRecordsBySubjectSemanticId = semanticId(
  'audit-trail',
  'use-case',
  'uc32-list-audit-records-by-subject',
);

function toView(record: AuditRecordState): AuditRecordView {
  return {
    recordId: record.recordId,
    sourceContext: record.sourceContext,
    sourceEventId: record.sourceEventId,
    actorId: record.actorId,
    action: record.action,
    subjectId: record.subjectId,
    retentionClass: record.retentionClass,
    occurredAt: record.occurredAt,
    appendedAt: record.appendedAt,
    position: record.position,
  };
}

interface ReadLogOutcome {
  readonly applied: boolean;
  readonly recordId: string;
}

function readLogEventId(queryEventId: string, subjectId: string): string {
  return JSON.stringify([queryEventId, subjectId]);
}

async function logRead(
  deps: AuditTrailDeps,
  input: {
    readonly eventId: string;
    readonly actorId: string;
    readonly action: string;
    readonly subjectId: string;
  },
): Promise<Result<ReadLogOutcome>> {
  return transact<ReadLogOutcome>(
    deps.unitOfWork,
    deps.dispatcher,
    async (): Promise<TransactionStep<ReadLogOutcome>> => {
      const outcome = await appendAuditRecord(deps, {
        eventId: deps.eventIds(),
        chainId: 'audit-trail',
        sourceContext: 'audit-trail',
        sourceEventId: readLogEventId(input.eventId, input.subjectId),
        actorId: input.actorId,
        action: input.action,
        subjectId: input.subjectId,
        retentionClass: 'other',
        occurredAt: deps.clock.now(),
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
}

function loggedSubjectIds(records: readonly AuditRecordState[]): string[] {
  return [...new Set(records.map((record) => record.subjectId))];
}

function readRequestError(queryEventId: string, actorId: string) {
  if (queryEventId.trim().length === 0) {
    return err(
      domainError(
        'validation',
        'audit.invalid-source-event',
        'A read must carry its request event id.',
      ),
    );
  }
  if (actorId.trim().length === 0) {
    return err(
      domainError(
        'validation',
        'audit.invalid-actor',
        'A read must name its actor.',
      ),
    );
  }
  return undefined;
}

export function createReadAuditTrailHandler(deps: AuditTrailDeps) {
  return {
    handle: async (
      query: ReadAuditTrailQuery,
    ): Promise<Result<AuditTrailView>> => {
      const invalid = readRequestError(query.eventId, query.actorId);
      if (invalid !== undefined) {
        return invalid;
      }
      if (!(await deps.access.canAccess(query.actorId, query.chainId))) {
        return boundaryAccessDenied(query.chainId);
      }
      const segments = await deps.chainSegments.segmentsOf(query.chainId);
      const readRecords = segments
        .filter((segment) => segment.state.expiredAt === null)
        .flatMap((segment) => segment.state.records);
      const subjectIds = loggedSubjectIds(readRecords);
      for (const subjectId of subjectIds) {
        const logged = await logRead(deps, {
          eventId: query.eventId,
          actorId: query.actorId,
          action: 'read-audit-trail',
          subjectId,
        });
        if (!logged.ok) {
          return logged;
        }
      }
      if (subjectIds.length === 0) {
        const logged = await logRead(deps, {
          eventId: query.eventId,
          actorId: query.actorId,
          action: 'read-audit-trail',
          subjectId: query.chainId,
        });
        if (!logged.ok) {
          return logged;
        }
      }
      return ok({
        chainId: query.chainId,
        segments: segments.map((segment) => ({
          segmentId: segment.state.segmentId,
          retentionClass: segment.state.retentionClass,
          sealedAt: segment.state.sealedAt,
          expiredAt: segment.state.expiredAt,
          recordCount: segment.state.records.length,
          records:
            segment.state.expiredAt !== null
              ? []
              : segment.state.records.map(toView),
        })),
      });
    },
  };
}

function boundaryAccessDenied(chainId: string): Result<never> {
  return err(
    boundaryError(
      'boundary.access-denied',
      'The actor may not read this chain.',
      { chainId },
    ),
  );
}

export function createListAuditRecordsBySubjectHandler(deps: AuditTrailDeps) {
  return {
    handle: async (
      query: ListAuditRecordsBySubjectQuery,
    ): Promise<Result<AuditRecordStatement>> => {
      const invalid = readRequestError(query.eventId, query.actorId);
      if (invalid !== undefined) {
        return invalid;
      }
      if (!(await deps.access.canAccess(query.actorId, query.chainId))) {
        return boundaryAccessDenied(query.chainId);
      }
      const logged = await logRead(deps, {
        eventId: query.eventId,
        actorId: query.actorId,
        action: 'list-audit-records-by-subject',
        subjectId: query.subjectId,
      });
      if (!logged.ok) {
        return logged;
      }
      const records = await deps.chainSegments.bySubject(
        query.chainId,
        query.subjectId,
      );
      return ok({
        subjectId: query.subjectId,
        records: records.map(toView),
      });
    },
  };
}
