import {
  domainError,
  err,
  ok,
  semanticId,
  type Result,
} from '@workspace/business-primitives';
import type {
  Clock,
  CommandHandler,
  DomainEventDispatcher,
  UnitOfWork,
} from '@workspace/executor-primitives';
import {
  ConsentArtifact,
  selectExpiredSubjects,
  type ConsentArtifactRepository,
} from '@workspace/consent-evidence-business';
import type {
  AppendConsentArtifactCommand,
  ExpireConsentArtifactsCommand,
  ShredSubjectKeyCommand,
} from './commands.ts';
import type {
  LegalHoldPort,
  SubjectClosurePort,
  SubjectKeyPort,
} from './ports.ts';
import { transact, type TransactionStep } from './transaction.ts';

export const uc49AppendConsentArtifactSemanticId = semanticId(
  'consent-evidence',
  'use-case',
  'uc49-append-consent-artifact',
);

export interface AppendResult {
  readonly applied: boolean;
  readonly artifactId: string;
}

export interface ExpiryResult {
  readonly expiredSubjectIds: readonly string[];
}

export interface ShredResult {
  readonly subjectId: string;
}

export interface ConsentHandlerDeps {
  readonly consentArtifacts: ConsentArtifactRepository;
  readonly subjectKeys: SubjectKeyPort;
  readonly legalHolds: LegalHoldPort;
  readonly closures: SubjectClosurePort;
  readonly unitOfWork: UnitOfWork;
  readonly dispatcher: DomainEventDispatcher;
  readonly clock: Clock;
}

function invalidEventId(): Result<never> {
  return err(
    domainError(
      'validation',
      'evidence.invalid-source-event',
      'A consent artifact must name the consent event it evidences.',
    ),
  );
}

function invalidOccurredAt(): Result<never> {
  return err(
    domainError(
      'validation',
      'evidence.invalid-occurred-at',
      'A consent artifact must carry a real consent timestamp.',
    ),
  );
}

export function createAppendConsentArtifactHandler(
  deps: ConsentHandlerDeps,
): CommandHandler<AppendConsentArtifactCommand, AppendResult> {
  return {
    handle: async (command) => {
      if (command.eventId.trim().length === 0) {
        return invalidEventId();
      }
      const occurredAt = new Date(command.occurredAt);
      if (Number.isNaN(occurredAt.getTime())) {
        return invalidOccurredAt();
      }
      return transact<AppendResult>(
        deps.unitOfWork,
        deps.dispatcher,
        async (): Promise<TransactionStep<AppendResult>> => {
          const existing = await deps.consentArtifacts.bySourceEvent(
            command.eventId,
          );
          if (existing !== undefined) {
            return {
              outcome: ok({
                applied: false,
                artifactId: existing.id,
              }),
              touched: [],
            };
          }
          const appended = ConsentArtifact.append({
            eventId: command.eventId,
            sourceGrantId: command.sourceGrantId,
            subjectId: command.subjectId,
            action: command.action,
            policyVersion: command.policyVersion,
            purpose: command.purpose,
            surface: command.surface,
            occurredAt,
            appendedAt: deps.clock.now(),
          });
          if (!appended.ok) {
            return { outcome: appended, touched: [] };
          }
          const saved = await deps.consentArtifacts.save(appended.value);
          if (!saved.ok) {
            return { outcome: saved, touched: [] };
          }
          return {
            outcome: ok({
              applied: true,
              artifactId: appended.value.id,
            }),
            touched: [appended.value],
          };
        },
      );
    },
  };
}

export function createExpireConsentArtifactsHandler(
  deps: ConsentHandlerDeps,
): CommandHandler<ExpireConsentArtifactsCommand, ExpiryResult> {
  return {
    handle: async (command) => {
      return transact(deps.unitOfWork, deps.dispatcher, async () => {
        const now = deps.clock.now();
        const expiredSubjectIds: string[] = [];
        for (const subjectId of command.subjectIds) {
          if (await deps.legalHolds.isUnderLegalHold(subjectId)) {
            continue;
          }
          const artifacts = await deps.consentArtifacts.bySubject(subjectId);
          if (artifacts.length === 0) {
            continue;
          }
          const lastArtifactAt = artifacts
            .map((artifact) => artifact.toState().appendedAt)
            .reduce((latest, appendedAt) =>
              appendedAt > latest ? appendedAt : latest,
            );
          const [expired] = selectExpiredSubjects(now, [
            { subjectId, lastArtifactAt },
          ]);
          if (expired === undefined) {
            continue;
          }
          const heldIds = await deps.legalHolds.heldArtifactIds(
            artifacts.map((artifact) => artifact.id),
          );
          const expectedIds = artifacts
            .filter((artifact) => !heldIds.has(artifact.id))
            .map((artifact) => artifact.id);
          if (expectedIds.length === 0) {
            continue;
          }
          const destroyed = await deps.consentArtifacts.destroyBySubject(
            subjectId,
            expectedIds,
          );
          if (!destroyed.ok) {
            return { outcome: destroyed, touched: [] };
          }
          const closed = await deps.closures.recordClosure(subjectId, now);
          if (!closed.ok) {
            return { outcome: closed, touched: [] };
          }
          expiredSubjectIds.push(subjectId);
        }
        return { outcome: ok({ expiredSubjectIds }), touched: [] };
      });
    },
  };
}

function invalidActor(): Result<never> {
  return err(
    domainError(
      'validation',
      'evidence.invalid-actor',
      'A one-way erasure command must name its actor.',
    ),
  );
}

export function createShredSubjectKeyHandler(
  deps: ConsentHandlerDeps,
): CommandHandler<ShredSubjectKeyCommand, ShredResult> {
  return {
    handle: async (command) => {
      if (command.actorId.trim().length === 0) {
        return invalidActor();
      }
      if (await deps.legalHolds.isUnderLegalHold(command.subjectId)) {
        return err(
          domainError(
            'conflict',
            'evidence.subject-under-hold',
            'A subject under legal hold keeps its key until the hold lifts.',
            { subjectId: command.subjectId },
          ),
        );
      }
      await deps.subjectKeys.shred(command.subjectId);
      return ok({ subjectId: command.subjectId });
    },
  };
}
