import { describe, expect, it } from 'vitest';
import type { Clock } from '@workspace/executor-primitives';
import { createInMemoryUnitOfWork } from '@workspace/executor-primitives';
import {
  ConsentArtifact,
  missingArtifacts,
  operationalRetentionMs,
  type ConsentArtifactRecord,
} from '@workspace/consent-evidence-business';
import {
  createAppendConsentArtifactHandler,
  createConsentArtifactsBySubjectHandler,
  createExpireConsentArtifactsHandler,
  createShredSubjectKeyHandler,
  type AppendConsentArtifactCommand,
  type ConsentHandlerDeps,
  type ExpireConsentArtifactsCommand,
  type ShredSubjectKeyCommand,
} from '@workspace/consent-evidence-executor';
import { createConsentArtifactRepository } from '../src/consent-artifact-store';
import { createInMemoryLegalHolds } from '../src/legal-hold-registry';
import { createInMemorySubjectAccess } from '../src/subject-access-registry';
import {
  createInMemorySubjectClosures,
  type SubjectClosureRegistry,
} from '../src/subject-closure-registry';
import {
  createInMemorySubjectKeyVault,
  type SubjectKeyVault,
} from '../src/subject-key-store';

const grantTime = new Date('2026-12-12T10:00:00.000Z');

interface World {
  readonly append: (command: AppendConsentArtifactCommand) => Promise<{
    ok: boolean;
    value?: { applied: boolean; artifactId: string };
  }>;
  readonly expire: (command: ExpireConsentArtifactsCommand) => Promise<{
    ok: boolean;
    value?: { expiredSubjectIds: readonly string[] };
  }>;
  readonly shred: (command: ShredSubjectKeyCommand) => Promise<{ ok: boolean }>;
  readonly evidenceOf: (subjectId: string) => Promise<
    readonly {
      artifactId: string;
      action: string;
      purpose: string;
      policyVersion: string;
    }[]
  >;
  readonly grantsWithoutArtifacts: (
    grants: readonly { sourceGrantId: string; subjectId: string }[],
  ) => Promise<readonly string[]>;
  readonly tombstones: ReadonlyMap<string, string>;
  readonly shreddedSubjects: ReadonlySet<string>;
  readonly setNow: (instant: Date) => void;
}

function createWorld(
  options: {
    legalHoldSubjects?: readonly string[];
    heldArtifactIds?: readonly string[];
    shreddedSubjects?: readonly string[];
  } = {},
): World {
  const unitOfWork = createInMemoryUnitOfWork<ConsentArtifactRecord>();
  const vault: SubjectKeyVault = createInMemorySubjectKeyVault(
    options.shreddedSubjects ?? [],
  );
  const closureRegistry: SubjectClosureRegistry =
    createInMemorySubjectClosures();
  const consentArtifacts = createConsentArtifactRepository(unitOfWork.store);
  const legalHolds = createInMemoryLegalHolds(
    options.legalHoldSubjects ?? [],
    options.heldArtifactIds ?? [],
  );
  const subjectAccess = createInMemorySubjectAccess([
    { actorId: 'compliance-reader', subjectId: 'subject-1' },
    { actorId: 'compliance-reader', subjectId: 'subject-hold' },
  ]);
  let instant = new Date(grantTime.getTime());
  const clock: Clock = { now: () => new Date(instant.getTime()) };
  const deps: ConsentHandlerDeps = {
    consentArtifacts,
    subjectKeys: vault.keys,
    legalHolds,
    closures: closureRegistry.closures,
    unitOfWork,
    dispatcher: { dispatch: async () => undefined },
    clock,
  };
  const appendHandler = createAppendConsentArtifactHandler(deps);
  const expireHandler = createExpireConsentArtifactsHandler(deps);
  const shredHandler = createShredSubjectKeyHandler(deps);
  const evidenceHandler = createConsentArtifactsBySubjectHandler({
    consentArtifacts,
    subjectAccess,
    subjectKeys: vault.keys,
  });
  return {
    append: (command) => appendHandler.handle(command),
    expire: (command) => expireHandler.handle(command),
    shred: (command) => shredHandler.handle(command),
    evidenceOf: async (subjectId) => {
      const statement = await evidenceHandler.handle({
        kind: 'query',
        name: 'consent-artifacts-by-subject',
        actorId: 'compliance-reader',
        subjectId,
      });
      return statement.ok ? statement.value.artifacts : [];
    },
    grantsWithoutArtifacts: async (grants) => {
      const backed = new Set<string>();
      for (const grant of grants) {
        const artifacts = await consentArtifacts.bySubject(grant.subjectId);
        if (
          artifacts.some(
            (artifact) =>
              artifact.sourceGrantId === grant.sourceGrantId &&
              artifact.action === 'grant',
          )
        ) {
          backed.add(grant.sourceGrantId);
        }
      }
      return missingArtifacts(grants, backed).map(
        (probe) => probe.sourceGrantId,
      );
    },
    tombstones: closureRegistry.tombstones,
    shreddedSubjects: vault.shreddedSubjects,
    setNow: (value) => {
      instant = value;
    },
  };
}

function consentCommand(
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
    occurredAt: grantTime.toISOString(),
    ...overrides,
  };
}

describe('grant evidence reconciliation scenario', () => {
  it('detects a grant without its artifact, backfills it and closes the gap', async () => {
    const world = createWorld();
    const grants = [
      { sourceGrantId: 'grant-1', subjectId: 'subject-1' },
      { sourceGrantId: 'grant-2', subjectId: 'subject-1' },
    ];

    const beforeBackfill = await world.grantsWithoutArtifacts(grants);
    await world.append(consentCommand({ sourceGrantId: 'grant-1' }));
    const afterFirstBackfill = await world.grantsWithoutArtifacts(grants);
    await world.append(
      consentCommand({
        eventId: 'grant-evt-2',
        sourceGrantId: 'grant-2',
      }),
    );
    const afterFullBackfill = await world.grantsWithoutArtifacts(grants);

    expect(beforeBackfill).toEqual(['grant-1', 'grant-2']);
    expect(afterFirstBackfill).toEqual(['grant-2']);
    expect(afterFullBackfill).toEqual([]);
  });

  it('replays one consent event to exactly one artifact', async () => {
    const world = createWorld();

    const first = await world.append(consentCommand());
    const replay = await world.append(consentCommand());

    expect(first).toMatchObject({
      ok: true,
      value: { applied: true, artifactId: 'consent-artifact:grant-evt-1' },
    });
    expect(replay).toMatchObject({
      ok: true,
      value: { applied: false, artifactId: 'consent-artifact:grant-evt-1' },
    });
    expect(await world.evidenceOf('subject-1')).toHaveLength(1);
  });

  it('keeps a withdraw of the same grant as its own machine-readable receipt', async () => {
    const world = createWorld();
    await world.append(consentCommand({ sourceGrantId: 'grant-1' }));

    const withdrawal = await world.append(
      consentCommand({
        eventId: 'withdraw-evt-1',
        sourceGrantId: 'grant-1',
        action: 'withdraw',
      }),
    );

    expect(withdrawal).toMatchObject({
      ok: true,
      value: { applied: true, artifactId: 'consent-artifact:withdraw-evt-1' },
    });
    const evidence = await world.evidenceOf('subject-1');
    expect(evidence).toEqual([
      expect.objectContaining({
        artifactId: 'consent-artifact:grant-evt-1',
        action: 'grant',
      }),
      expect.objectContaining({
        artifactId: 'consent-artifact:withdraw-evt-1',
        action: 'withdraw',
        purpose: 'marketing-email',
        policyVersion: '2026-06',
      }),
    ]);
  });
});

describe('retention and erasure scenario', () => {
  it('destroys expired evidence, spares legal holds, records closures and shreds on erasure', async () => {
    const world = createWorld({ legalHoldSubjects: ['subject-hold'] });
    await world.append(consentCommand({ sourceGrantId: 'grant-1' }));
    await world.append(
      consentCommand({
        eventId: 'grant-evt-hold',
        sourceGrantId: 'grant-hold',
        subjectId: 'subject-hold',
      }),
    );

    world.setNow(
      new Date(grantTime.getTime() + operationalRetentionMs + 86_400_000),
    );
    const expired = await world.expire({
      kind: 'command',
      name: 'expire-consent-artifacts',
      subjectIds: ['subject-1', 'subject-hold'],
    } satisfies ExpireConsentArtifactsCommand);

    expect(expired).toMatchObject({
      ok: true,
      value: { expiredSubjectIds: ['subject-1'] },
    });
    expect(await world.evidenceOf('subject-1')).toEqual([]);
    expect(world.tombstones.get('subject-1')).toBeDefined();

    const shred = await world.shred({
      kind: 'command',
      name: 'shred-subject-key',
      actorId: 'erasure-officer',
      subjectId: 'subject-1',
    } satisfies ShredSubjectKeyCommand);
    expect(shred).toMatchObject({ ok: true });
    expect(world.shreddedSubjects.has('subject-1')).toBe(true);
    expect(await world.evidenceOf('subject-1')).toEqual([]);
  });

  it('destroys only the artifacts outside an artifact-scoped legal hold', async () => {
    const world = createWorld({
      heldArtifactIds: ['consent-artifact:grant-evt-held'],
    });
    await world.append(consentCommand({ sourceGrantId: 'grant-1' }));
    await world.append(
      consentCommand({
        eventId: 'grant-evt-held',
        sourceGrantId: 'grant-held',
      }),
    );

    world.setNow(
      new Date(grantTime.getTime() + operationalRetentionMs + 86_400_000),
    );
    const expired = await world.expire({
      kind: 'command',
      name: 'expire-consent-artifacts',
      subjectIds: ['subject-1'],
    } satisfies ExpireConsentArtifactsCommand);

    expect(expired).toMatchObject({
      ok: true,
      value: { expiredSubjectIds: ['subject-1'] },
    });
    expect(await world.evidenceOf('subject-1')).toEqual([
      expect.objectContaining({
        artifactId: 'consent-artifact:grant-evt-held',
      }),
    ]);
    expect(world.tombstones.get('subject-1')).toBeDefined();
  });

  it('refuses to shred the key of a held subject', async () => {
    const world = createWorld({ legalHoldSubjects: ['subject-hold'] });

    const shred = await world.shred({
      kind: 'command',
      name: 'shred-subject-key',
      actorId: 'erasure-officer',
      subjectId: 'subject-hold',
    } satisfies ShredSubjectKeyCommand);

    expect(shred).toMatchObject({ ok: false });
  });
});

describe('consent evidence adapters', () => {
  function appendedArtifact(eventId: string, subjectId: string) {
    const appended = ConsentArtifact.append({
      eventId,
      sourceGrantId: `grant-${eventId}`,
      subjectId,
      action: 'grant',
      policyVersion: '2026-06',
      purpose: 'marketing-email',
      surface: 'web-checkout',
      occurredAt: grantTime,
      appendedAt: grantTime,
    });
    if (!appended.ok) {
      throw new Error('fixture append failed');
    }
    return appended.value;
  }

  it('rejects a duplicate append and a destroy naming a foreign subject artifact', async () => {
    const unitOfWork = createInMemoryUnitOfWork<ConsentArtifactRecord>();
    const repo = createConsentArtifactRepository(unitOfWork.store);
    const first = appendedArtifact('evt-1', 'subject-1');
    const other = appendedArtifact('evt-2', 'subject-2');

    const saved = await unitOfWork.withTransaction(async () =>
      repo.save(first),
    );
    const duplicate = await repo.save(first);
    const foreignDestroy = await repo.destroyBySubject('subject-1', [other.id]);
    const missingDestroy = await repo.destroyBySubject('subject-1', [
      'consent-artifact:evt-unknown',
    ]);

    expect(saved).toMatchObject({ ok: true });
    expect(duplicate).toMatchObject({
      ok: false,
      error: { code: 'evidence.already-appended' },
    });
    expect(foreignDestroy).toMatchObject({
      ok: false,
      error: { code: 'evidence.destroy-conflict' },
    });
    expect(missingDestroy).toMatchObject({
      ok: false,
      error: { code: 'evidence.destroy-conflict' },
    });
  });

  it('records a subject closure once and keeps the first tombstone', async () => {
    const registry = createInMemorySubjectClosures();

    await registry.closures.recordClosure('subject-1', grantTime);
    await registry.closures.recordClosure(
      'subject-1',
      new Date(grantTime.getTime() + 1000),
    );

    expect(registry.tombstones.get('subject-1')).toBe(grantTime.toISOString());
  });
});
