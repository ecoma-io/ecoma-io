import { describe, expect, it } from 'vitest';
import { domainError, err, ok } from '@workspace/business-primitives';
import { createInMemoryUnitOfWork } from '@workspace/executor-primitives';
import type {
  Clock,
  DomainEventDispatcher,
} from '@workspace/executor-primitives';
import {
  ConsentArtifact,
  operationalRetentionMs,
  type ConsentArtifactRepository,
  type ConsentArtifactState,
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
import {
  createAppendConsentArtifactHandler,
  createExpireConsentArtifactsHandler,
  createShredSubjectKeyHandler,
  type ConsentHandlerDeps,
} from './consent-handlers.ts';

const occurredAt = new Date('2026-12-12T10:00:00.000Z');
const clock: Clock = { now: () => new Date(occurredAt.getTime()) };

function recordingDispatcher(): DomainEventDispatcher & {
  readonly names: string[];
} {
  const names: string[] = [];
  return {
    names,
    dispatch: async (events) => {
      names.push(...events.map((event) => event.name));
    },
  };
}

interface ConsentRepoDouble extends ConsentArtifactRepository {
  failNextSave(): void;
  seed(state: ConsentArtifactState): void;
}

function consentRepo(): ConsentRepoDouble {
  const records = new Map<
    string,
    { state: ConsentArtifactState; version: number }
  >();
  let failNext = false;
  return {
    bySourceEvent: async (sourceEventId) => {
      const record = records.get(`consent-artifact:${sourceEventId}`);
      return record === undefined
        ? undefined
        : ConsentArtifact.reconstitute(record.state, record.version);
    },
    bySubject: async (subjectId) =>
      [...records.values()]
        .filter((record) => record.state.subjectId === subjectId)
        .map((record) =>
          ConsentArtifact.reconstitute(record.state, record.version),
        ),
    save: async (artifact) => {
      if (failNext || records.has(artifact.id)) {
        failNext = false;
        return err(
          domainError(
            'conflict',
            'evidence.already-appended',
            'Duplicate append.',
          ),
        );
      }
      records.set(artifact.id, {
        state: artifact.toState(),
        version: artifact.version,
      });
      return ok(undefined);
    },
    destroyBySubject: async (subjectId, expectedArtifactIds) => {
      for (const id of expectedArtifactIds) {
        const record = records.get(id);
        if (record?.state.subjectId !== subjectId) {
          return err(
            domainError(
              'conflict',
              'evidence.destroy-conflict',
              'The evidence set changed concurrently.',
            ),
          );
        }
      }
      for (const id of expectedArtifactIds) {
        records.delete(id);
      }
      return ok(undefined);
    },
    failNextSave: () => {
      failNext = true;
    },
    seed: (state) => {
      records.set(`consent-artifact:${state.sourceEventId}`, {
        state,
        version: 1,
      });
    },
  };
}

function world(
  options: {
    legalHold?: boolean;
    heldArtifactIds?: readonly string[];
  } = {},
) {
  const repo = consentRepo();
  const shredded = new Set<string>();
  const tombstones = new Map<string, string>();
  const legalHolds: LegalHoldPort = {
    isUnderLegalHold: async () => options.legalHold ?? false,
    heldArtifactIds: async (artifactIds) =>
      new Set(
        (options.heldArtifactIds ?? []).filter((held) =>
          artifactIds.includes(held),
        ),
      ),
  };
  const subjectKeys: SubjectKeyPort = {
    shred: async (subjectId) => {
      shredded.add(subjectId);
    },
    isShredded: async (subjectId) => shredded.has(subjectId),
  };
  const closures: SubjectClosurePort = {
    recordClosure: async (subjectId, closedAt) => {
      if (!tombstones.has(subjectId)) {
        tombstones.set(subjectId, closedAt.toISOString());
      }
      return ok(undefined);
    },
  };
  const unitOfWork = createInMemoryUnitOfWork();
  const dispatcher = recordingDispatcher();
  const deps: ConsentHandlerDeps = {
    consentArtifacts: repo,
    subjectKeys,
    legalHolds,
    closures,
    unitOfWork,
    dispatcher,
    clock,
  };
  return { deps, repo, dispatcher, shredded, tombstones };
}

function appendCommand(
  overrides: Partial<AppendConsentArtifactCommand> = {},
): AppendConsentArtifactCommand {
  return {
    kind: 'command',
    name: 'append-consent-artifact',
    eventId: 'grant-evt-1',
    sourceGrantId: 'grant-1',
    subjectId: 'subject-1',
    action: 'grant',
    policyVersion: '2026-06',
    purpose: 'marketing-email',
    surface: 'web-checkout',
    occurredAt: occurredAt.toISOString(),
    ...overrides,
  };
}

describe('append-consent-artifact handler', () => {
  it('appends one artifact per consent event and dispatches the receipt event', async () => {
    const { deps, repo, dispatcher } = world();

    const result =
      await createAppendConsentArtifactHandler(deps).handle(appendCommand());

    expect(result).toMatchObject({
      ok: true,
      value: { applied: true, artifactId: 'consent-artifact:grant-evt-1' },
    });
    expect(await repo.bySubject('subject-1')).toHaveLength(1);
    expect(dispatcher.names).toEqual([
      'consent-evidence:domain-event:consent-artifact-appended',
    ]);
  });

  it('keeps a later withdraw of the same grant as distinct evidence', async () => {
    const { deps, repo, dispatcher } = world();
    const handler = createAppendConsentArtifactHandler(deps);
    await handler.handle(appendCommand());

    const withdrawal = await handler.handle(
      appendCommand({ eventId: 'withdraw-evt-1', action: 'withdraw' }),
    );

    expect(withdrawal).toMatchObject({
      ok: true,
      value: { applied: true, artifactId: 'consent-artifact:withdraw-evt-1' },
    });
    expect(await repo.bySubject('subject-1')).toHaveLength(2);
    expect(dispatcher.names).toHaveLength(2);
  });

  it('replays the same consent event idempotently without a second artifact', async () => {
    const { deps, repo, dispatcher } = world();
    const handler = createAppendConsentArtifactHandler(deps);
    await handler.handle(appendCommand());

    const replay = await handler.handle(appendCommand());

    expect(replay).toMatchObject({
      ok: true,
      value: { applied: false, artifactId: 'consent-artifact:grant-evt-1' },
    });
    expect(await repo.bySubject('subject-1')).toHaveLength(1);
    expect(dispatcher.names).toHaveLength(1);
  });

  it('rejects an action outside the consent evidence vocabulary', async () => {
    const { deps, dispatcher } = world();

    const result = await createAppendConsentArtifactHandler(deps).handle(
      appendCommand({ action: 'opt-out' as 'grant' }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'evidence.invalid-action' },
    });
    expect(dispatcher.names).toHaveLength(0);
  });

  it('rejects a blank consent event id', async () => {
    const { deps, dispatcher } = world();

    const result = await createAppendConsentArtifactHandler(deps).handle(
      appendCommand({ eventId: '  ' }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'evidence.invalid-source-event' },
    });
    expect(dispatcher.names).toHaveLength(0);
  });

  it('rejects an occurredAt that does not parse into a real instant', async () => {
    const { deps, dispatcher } = world();

    const result = await createAppendConsentArtifactHandler(deps).handle(
      appendCommand({ occurredAt: 'not-a-timestamp' }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'evidence.invalid-occurred-at' },
    });
    expect(dispatcher.names).toHaveLength(0);
  });

  it('surfaces a repository conflict without dispatching events', async () => {
    const { deps, repo, dispatcher } = world();
    repo.failNextSave();

    const result =
      await createAppendConsentArtifactHandler(deps).handle(appendCommand());

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'evidence.already-appended' },
    });
    expect(dispatcher.names).toHaveLength(0);
  });
});

describe('expire-consent-artifacts handler', () => {
  const longAgo = new Date(
    occurredAt.getTime() - operationalRetentionMs - 86_400_000,
  ).toISOString();

  function seedOldEvidence(repo: ConsentRepoDouble): void {
    repo.seed({
      sourceEventId: 'grant-evt-old',
      sourceGrantId: 'grant-old',
      subjectId: 'subject-1',
      action: 'grant',
      policyVersion: '2026-06',
      purpose: 'marketing-email',
      surface: 'web-checkout',
      occurredAt: longAgo,
      appendedAt: longAgo,
    });
  }

  function expireCommand(
    subjectIds: readonly string[],
  ): ExpireConsentArtifactsCommand {
    return {
      kind: 'command',
      name: 'expire-consent-artifacts',
      subjectIds,
    };
  }

  it('destroys evidence of subjects past the operational retention and records the closure', async () => {
    const { deps, repo, tombstones, dispatcher } = world();
    seedOldEvidence(repo);

    const result = await createExpireConsentArtifactsHandler(deps).handle(
      expireCommand(['subject-1']),
    );

    expect(result).toMatchObject({
      ok: true,
      value: { expiredSubjectIds: ['subject-1'] },
    });
    expect(await repo.bySubject('subject-1')).toHaveLength(0);
    expect(tombstones.get('subject-1')).toBe(occurredAt.toISOString());
    expect(dispatcher.names).toHaveLength(0);
  });

  it('keeps evidence of subjects still inside the retention window', async () => {
    const { deps, repo } = world();
    seedOldEvidence(repo);
    await createAppendConsentArtifactHandler(deps).handle(
      appendCommand({ eventId: 'grant-evt-2', sourceGrantId: 'grant-2' }),
    );

    const result = await createExpireConsentArtifactsHandler(deps).handle(
      expireCommand(['subject-1']),
    );

    expect(result).toMatchObject({
      ok: true,
      value: { expiredSubjectIds: [] },
    });
    expect(await repo.bySubject('subject-1')).toHaveLength(2);
  });

  it('spares subjects under a full legal hold', async () => {
    const { deps, repo, tombstones } = world({ legalHold: true });
    seedOldEvidence(repo);

    const result = await createExpireConsentArtifactsHandler(deps).handle(
      expireCommand(['subject-1']),
    );

    expect(result).toMatchObject({
      ok: true,
      value: { expiredSubjectIds: [] },
    });
    expect(await repo.bySubject('subject-1')).toHaveLength(1);
    expect(tombstones.size).toBe(0);
  });

  it('destroys only artifacts outside an artifact-scoped legal hold', async () => {
    const { deps, repo, tombstones } = world({
      heldArtifactIds: ['consent-artifact:grant-evt-held'],
    });
    seedOldEvidence(repo);
    repo.seed({
      sourceEventId: 'grant-evt-held',
      sourceGrantId: 'grant-held',
      subjectId: 'subject-1',
      action: 'grant',
      policyVersion: '2026-06',
      purpose: 'marketing-email',
      surface: 'web-checkout',
      occurredAt: longAgo,
      appendedAt: longAgo,
    });

    const result = await createExpireConsentArtifactsHandler(deps).handle(
      expireCommand(['subject-1']),
    );

    expect(result).toMatchObject({
      ok: true,
      value: { expiredSubjectIds: ['subject-1'] },
    });
    const remaining = await repo.bySubject('subject-1');
    expect(remaining.map((artifact) => artifact.id)).toEqual([
      'consent-artifact:grant-evt-held',
    ]);
    expect(tombstones.get('subject-1')).toBe(occurredAt.toISOString());
  });

  it('skips subjects without any artifact', async () => {
    const { deps, tombstones } = world();

    const result = await createExpireConsentArtifactsHandler(deps).handle(
      expireCommand(['subject-unknown']),
    );

    expect(result).toMatchObject({
      ok: true,
      value: { expiredSubjectIds: [] },
    });
    expect(tombstones.size).toBe(0);
  });
});

describe('shred-subject-key handler', () => {
  function shredCommand(
    overrides: Partial<ShredSubjectKeyCommand> = {},
  ): ShredSubjectKeyCommand {
    return {
      kind: 'command',
      name: 'shred-subject-key',
      actorId: 'erasure-officer',
      subjectId: 'subject-1',
      ...overrides,
    };
  }

  it('shreds the subject key through the port', async () => {
    const { deps, shredded } = world();

    const result =
      await createShredSubjectKeyHandler(deps).handle(shredCommand());

    expect(result).toMatchObject({
      ok: true,
      value: { subjectId: 'subject-1' },
    });
    expect(shredded.has('subject-1')).toBe(true);
  });

  it('refuses to shred the key of a subject under legal hold', async () => {
    const { deps, shredded } = world({ legalHold: true });

    const result =
      await createShredSubjectKeyHandler(deps).handle(shredCommand());

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'evidence.subject-under-hold' },
    });
    expect(shredded.size).toBe(0);
  });

  it('refuses an erasure without a named actor', async () => {
    const { deps, shredded } = world();

    const result = await createShredSubjectKeyHandler(deps).handle(
      shredCommand({ actorId: ' ' }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'evidence.invalid-actor' },
    });
    expect(shredded.size).toBe(0);
  });
});
