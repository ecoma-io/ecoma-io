import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '@workspace/business-primitives';
import { createInMemoryUnitOfWork } from '@workspace/executor-primitives';
import type {
  Clock,
  DomainEventDispatcher,
  UnitOfWork,
} from '@workspace/executor-primitives';
import {
  ChainSegment,
  type ChainSegmentRecord,
  type ChainSegmentRepository,
  type RetentionClass,
} from '@workspace/audit-trail-business';
import { appendAuditRecord, type AuditTrailDeps } from './audit-handlers.ts';
import type { AnchorPort, Hasher } from './ports.ts';
import {
  createListAuditRecordsBySubjectHandler,
  createReadAuditTrailHandler,
} from './query-handlers.ts';

const baseTime = new Date('2026-01-01T00:00:00.000Z');

const toyHash = (input: string): string => {
  let state = 5381;
  for (const byte of Buffer.from(input, 'utf8')) {
    state = ((state * 33) ^ byte) >>> 0;
  }
  return `h${state.toString(16)}`;
};

function segmentKey(chainId: string, segmentNumber: number): string {
  return `chain-segment:${chainId}:${segmentNumber}`;
}

interface World {
  readonly store: Map<string, ChainSegmentRecord>;
  readonly repo: ChainSegmentRepository;
  readonly deniedActors: Set<string>;
  readonly unitOfWork: UnitOfWork;
  readonly dispatcher: DomainEventDispatcher & {
    readonly events: DomainEvent[];
  };
  readonly deps: AuditTrailDeps;
}

function createWorld(): World {
  const store = new Map<string, ChainSegmentRecord>();
  const anchorDigests = new Map<string, string>();
  const deniedActors = new Set<string>();
  const unitOfWork = createInMemoryUnitOfWork<ChainSegmentRecord>();
  const events: DomainEvent[] = [];
  const instant = new Date(baseTime.getTime());
  const clock: Clock = { now: () => new Date(instant.getTime()) };
  let generatedEventIds = 0;
  const eventIds = () => {
    generatedEventIds += 1;
    return `evt-gen-${generatedEventIds}`;
  };
  const repo: ChainSegmentRepository = {
    openSegmentOf: (chainId) => {
      const open = [...store.values()]
        .filter((record) => record.state.chainId === chainId)
        .sort((a, b) => a.state.segmentNumber - b.state.segmentNumber)
        .find(
          (record) =>
            record.state.digest === null && record.state.expiredAt === null,
        );
      return Promise.resolve(open);
    },
    segmentsOf: (chainId) =>
      Promise.resolve(
        [...store.values()]
          .filter((record) => record.state.chainId === chainId)
          .sort((a, b) => a.state.segmentNumber - b.state.segmentNumber),
      ),
    bySegmentId: (segmentId) =>
      Promise.resolve(
        [...store.values()].find(
          (record) => record.state.segmentId === segmentId,
        ),
      ),
    lastSealedOf: (chainId) => {
      const sealed = [...store.values()]
        .filter(
          (record) =>
            record.state.chainId === chainId && record.state.digest !== null,
        )
        .sort((a, b) => a.state.segmentNumber - b.state.segmentNumber)
        .at(-1);
      return Promise.resolve(
        sealed === undefined || sealed.state.digest === null
          ? undefined
          : {
              segmentId: sealed.state.segmentId,
              segmentNumber: sealed.state.segmentNumber,
              digest: sealed.state.digest,
            },
      );
    },
    bySourceEvent: (chainId, sourceContext, sourceEventId) =>
      Promise.resolve(
        [...store.values()]
          .filter((record) => record.state.chainId === chainId)
          .flatMap((record) => record.state.records)
          .find(
            (entry) =>
              entry.sourceContext === sourceContext &&
              entry.sourceEventId === sourceEventId,
          ),
      ),
    bySubject: (chainId, subjectId) =>
      Promise.resolve(
        [...store.values()]
          .filter((record) => record.state.chainId === chainId)
          .flatMap((record) => record.state.records)
          .filter((entry) => entry.subjectId === subjectId),
      ),
    save: (segment, expectedVersion) => {
      const key = segmentKey(segment.chainId, segment.segmentNumber);
      const storedVersion = store.get(key)?.version ?? 0;
      if (storedVersion !== expectedVersion) {
        return Promise.resolve({
          ok: false,
          error: {
            code: 'audit.version-conflict',
            category: 'conflict',
            message: 'The chain segment changed concurrently.',
            details: { expectedVersion, storedVersion },
          },
        });
      }
      store.set(key, { state: segment.toState(), version: segment.version });
      return Promise.resolve({ ok: true, value: undefined });
    },
  };
  const hasher: Hasher = { hash: (value) => toyHash(value) };
  const anchors: AnchorPort = {
    write: (segmentId, digest) => {
      anchorDigests.set(segmentId, digest);
      return Promise.resolve({ ok: true, value: undefined });
    },
    digestOf: (segmentId) => Promise.resolve(anchorDigests.get(segmentId)),
  };
  const access = {
    canAccess: (actorId: string) => Promise.resolve(!deniedActors.has(actorId)),
  };
  const dispatcher: DomainEventDispatcher & { readonly events: DomainEvent[] } =
    {
      events,
      dispatch: async (batch) => {
        events.push(...batch);
      },
    };
  return {
    store,
    repo,
    deniedActors,
    unitOfWork,
    dispatcher,
    deps: {
      chainSegments: repo,
      hasher,
      anchors,
      subjectKeys: { dropKey: () => Promise.resolve() },
      legalHolds: { isUnderLegalHold: () => Promise.resolve(false) },
      access,
      unitOfWork,
      dispatcher,
      clock,
      eventIds,
    },
  };
}

async function seedSealedAndExpiredSegment(world: World): Promise<Date> {
  await appendVia(world);
  const openSegment = world.store.get(segmentKey('payment', 1));
  if (openSegment === undefined) {
    throw new Error('segment must exist in tests');
  }
  const loaded = ChainSegment.reconstitute(
    openSegment.state,
    openSegment.version,
  );
  const sealed = loaded.seal(
    { eventId: 'evt-seal-x', sealedAt: baseTime },
    (value) => world.deps.hasher.hash(value),
  );
  if (!sealed.ok) {
    throw new Error('fixture seal failed');
  }
  await world.deps.anchors.write(loaded.id, sealed.value);
  const saved = await world.repo.save(loaded, openSegment.version);
  if (!saved.ok) {
    throw new Error('fixture save failed');
  }
  const expiredAggregate = ChainSegment.reconstitute(
    loaded.toState(),
    loaded.version,
  );
  const pastRetention = new Date(
    baseTime.getTime() + 11 * 365 * 24 * 60 * 60 * 1000,
  );
  const dropped = expiredAggregate.expire({
    eventId: 'evt-expire-x',
    expiredAt: pastRetention,
  });
  if (!dropped.ok) {
    throw new Error('fixture expire failed');
  }
  const expiredSaved = await world.repo.save(expiredAggregate, loaded.version);
  if (!expiredSaved.ok) {
    throw new Error('fixture save failed');
  }
  return pastRetention;
}

async function appendVia(
  world: World,
  overrides: {
    readonly chainId?: string;
    readonly sourceEventId?: string;
    readonly subjectId?: string;
    readonly retentionClass?: RetentionClass;
    readonly eventId?: string;
  } = {},
) {
  const outcome = await appendAuditRecord(world.deps, {
    eventId: overrides.eventId ?? 'evt-append-1',
    chainId: overrides.chainId ?? 'payment',
    sourceContext: overrides.chainId ?? 'payment',
    sourceEventId: overrides.sourceEventId ?? 'evt-1',
    actorId: 'actor-1',
    action: 'payment-succeeded',
    subjectId: overrides.subjectId ?? 'org-1',
    retentionClass: overrides.retentionClass ?? 'financial',
    occurredAt: baseTime,
  });
  if (!outcome.ok) {
    throw new Error('append must succeed in tests');
  }
  return outcome.value;
}

describe('read-audit-trail', () => {
  it('returns segment views and logs the read', async () => {
    const world = createWorld();
    await appendVia(world);
    const view = await createReadAuditTrailHandler(world.deps).handle({
      kind: 'query',
      name: 'read-audit-trail',
      eventId: 'evt-read-1',
      actorId: 'auditor-1',
      chainId: 'payment',
    });

    expect(view).toMatchObject({
      ok: true,
      value: {
        chainId: 'payment',
        segments: [
          {
            segmentId: 'chain-segment:payment:1',
            retentionClass: 'financial',
            expiredAt: null,
            recordCount: 1,
          },
        ],
      },
    });
    const firstSegment = view.ok ? view.value.segments[0] : undefined;
    expect(firstSegment?.records[0]).toMatchObject({
      recordId: 'audit-record:payment:evt-1',
      action: 'payment-succeeded',
    });
    const readRecord = await world.repo.bySourceEvent(
      'audit-trail',
      'audit-trail',
      JSON.stringify(['evt-read-1', 'org-1']),
    );
    expect(readRecord).toMatchObject({
      action: 'read-audit-trail',
      actorId: 'auditor-1',
      subjectId: 'org-1',
      retentionClass: 'other',
    });
    expect(world.dispatcher.events.map((event) => event.name)).toEqual([
      'audit-trail:domain-event:audit-record-appended',
    ]);
    expect(world.dispatcher.events[0]).toMatchObject({
      eventId: 'evt-gen-1',
      payload: {
        sourceEventId: JSON.stringify(['evt-read-1', 'org-1']),
        subjectId: 'org-1',
      },
    });
  });

  it('refuses a reader without access to the chain', async () => {
    const world = createWorld();
    await appendVia(world);
    world.deniedActors.add('auditor-1');
    const result = await createReadAuditTrailHandler(world.deps).handle({
      kind: 'query',
      name: 'read-audit-trail',
      eventId: 'evt-read-denied',
      actorId: 'auditor-1',
      chainId: 'payment',
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'boundary.access-denied' },
    });
    expect(world.dispatcher.events).toHaveLength(0);
  });

  it('refuses a read without a request event id', async () => {
    const world = createWorld();
    const result = await createReadAuditTrailHandler(world.deps).handle({
      kind: 'query',
      name: 'read-audit-trail',
      eventId: '',
      actorId: 'auditor-1',
      chainId: 'payment',
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.invalid-source-event' },
    });
  });

  it('hides record payloads of expired segments', async () => {
    const world = createWorld();
    const pastRetention = await seedSealedAndExpiredSegment(world);
    const view = await createReadAuditTrailHandler(world.deps).handle({
      kind: 'query',
      name: 'read-audit-trail',
      eventId: 'evt-read-2',
      actorId: 'auditor-1',
      chainId: 'payment',
    });

    const segment = view.ok ? view.value.segments[0] : undefined;
    expect(segment?.expiredAt).toBe(pastRetention.toISOString());
    expect(segment?.records).toEqual([]);
    expect(segment?.recordCount).toBe(1);
  });
});

describe('list-audit-records-by-subject', () => {
  it('propagates the log failure when the read cannot be recorded', async () => {
    const world = createWorld();
    const result = await createReadAuditTrailHandler(world.deps).handle({
      kind: 'query',
      name: 'read-audit-trail',
      eventId: '',
      actorId: 'auditor-1',
      chainId: 'payment',
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.invalid-source-event' },
    });
  });

  it('returns only the subject records and logs the read', async () => {
    const world = createWorld();
    await appendVia(world, { sourceEventId: 'evt-1', subjectId: 'subject-1' });
    await appendVia(world, {
      eventId: 'evt-append-2',
      sourceEventId: 'evt-2',
      subjectId: 'subject-2',
    });
    const statement = await createListAuditRecordsBySubjectHandler(
      world.deps,
    ).handle({
      kind: 'query',
      name: 'list-audit-records-by-subject',
      eventId: 'evt-list-1',
      actorId: 'auditor-1',
      chainId: 'payment',
      subjectId: 'subject-1',
    });

    expect(statement).toMatchObject({
      ok: true,
      value: {
        subjectId: 'subject-1',
        records: [
          {
            recordId: 'audit-record:payment:evt-1',
            subjectId: 'subject-1',
          },
        ],
      },
    });
    const readRecord = await world.repo.bySourceEvent(
      'audit-trail',
      'audit-trail',
      JSON.stringify(['evt-list-1', 'subject-1']),
    );
    expect(readRecord).toMatchObject({
      action: 'list-audit-records-by-subject',
      subjectId: 'subject-1',
    });
  });

  it('refuses a subject listing without access to the chain', async () => {
    const world = createWorld();
    await appendVia(world, { sourceEventId: 'evt-1', subjectId: 'subject-1' });
    world.deniedActors.add('auditor-1');
    const result = await createListAuditRecordsBySubjectHandler(
      world.deps,
    ).handle({
      kind: 'query',
      name: 'list-audit-records-by-subject',
      eventId: 'evt-list-denied',
      actorId: 'auditor-1',
      chainId: 'payment',
      subjectId: 'subject-1',
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'boundary.access-denied' },
    });
  });
});
