import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '@workspace/business-primitives';
import { createInMemoryUnitOfWork } from '@workspace/executor-primitives';
import type {
  Clock,
  DomainEventDispatcher,
  UnitOfWork,
} from '@workspace/executor-primitives';
import {
  AuditTrailEvents,
  ChainSegment,
  chainRecordHash,
  genesisDigest,
  recordFingerprint,
  segmentDigest,
  type AuditRecordState,
  type ChainSegmentRecord,
  type ChainSegmentRepository,
  type ChainSegmentState,
  type RetentionClass,
} from '@workspace/audit-trail-business';
import {
  createAppendAuditRecordHandler,
  createCryptoShredSubjectHandler,
  createExpireSealedSegmentHandler,
  createSealChainSegmentHandler,
  createVerifyAuditChainHandler,
  type AuditTrailDeps,
} from './audit-handlers.ts';
import type {
  AnchorPort,
  Hasher,
  LegalHoldPort,
  SubjectKeyPort,
} from './ports.ts';
import type {
  AppendAuditRecordCommand,
  CryptoShredSubjectCommand,
  ExpireSealedSegmentCommand,
  SealChainSegmentCommand,
  VerifyAuditChainCommand,
} from './commands.ts';

const baseTime = new Date('2026-01-01T00:00:00.000Z');
const dayMs = 24 * 60 * 60 * 1000;
const tenYearsMs = 10 * 365 * dayMs;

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

function storedSegment(world: World, key: string): ChainSegmentRecord {
  const stored = world.store.get(key);
  if (stored === undefined) {
    throw new Error('segment must exist in tests');
  }
  return stored;
}

function firstRecord(state: ChainSegmentState): AuditRecordState {
  const record = state.records[0];
  if (record === undefined) {
    throw new Error('record must exist in tests');
  }
  return record;
}

function appendCommand(
  overrides: Partial<AppendAuditRecordCommand> = {},
): AppendAuditRecordCommand {
  return {
    kind: 'command',
    name: 'append-audit-record',
    eventId: 'evt-append-1',
    chainId: 'payment',
    sourceContext: 'payment',
    sourceEventId: 'evt-1',
    actorId: 'actor-1',
    action: 'payment-succeeded',
    subjectId: 'org-1',
    retentionClass: 'financial',
    occurredAt: baseTime.toISOString(),
    ...overrides,
  };
}

interface World {
  readonly store: Map<string, ChainSegmentRecord>;
  readonly repo: ChainSegmentRepository;
  readonly anchorDigests: Map<string, string>;
  readonly shreddedSubjects: Set<string>;
  readonly heldSubjects: Set<string>;
  readonly deniedActors: Set<string>;
  readonly unitOfWork: UnitOfWork;
  readonly dispatcher: DomainEventDispatcher & {
    readonly events: DomainEvent[];
  };
  readonly deps: AuditTrailDeps;
  failNextSave(): void;
  setNow(instant: Date): void;
}

function createWorld(): World {
  const store = new Map<string, ChainSegmentRecord>();
  const anchorDigests = new Map<string, string>();
  const shreddedSubjects = new Set<string>();
  const heldSubjects = new Set<string>();
  const deniedActors = new Set<string>();
  const unitOfWork = createInMemoryUnitOfWork<ChainSegmentRecord>();
  const events: DomainEvent[] = [];
  let instant = new Date(baseTime.getTime());
  const clock: Clock = { now: () => new Date(instant.getTime()) };
  let generatedEventIds = 0;
  const eventIds = () => {
    generatedEventIds += 1;
    return `evt-gen-${generatedEventIds}`;
  };
  const failingSave = { active: false };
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
      if (failingSave.active) {
        return Promise.resolve({
          ok: false,
          error: {
            code: 'audit.version-conflict',
            category: 'conflict',
            message: 'forced save failure',
            details: {},
          },
        });
      }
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
      const existing = anchorDigests.get(segmentId);
      if (existing !== undefined && existing !== digest) {
        return Promise.resolve({
          ok: false,
          error: {
            code: 'audit.anchor-conflict',
            category: 'conflict',
            message: 'The anchor vault already pins a different digest.',
            details: { segmentId, existingDigest: existing },
          },
        });
      }
      anchorDigests.set(segmentId, digest);
      return Promise.resolve({ ok: true, value: undefined });
    },
    digestOf: (segmentId) => Promise.resolve(anchorDigests.get(segmentId)),
  };
  const subjectKeys: SubjectKeyPort = {
    dropKey: (subjectId) => {
      shreddedSubjects.add(subjectId);
      return Promise.resolve();
    },
  };
  const legalHolds: LegalHoldPort = {
    isUnderLegalHold: (subjectId) =>
      Promise.resolve(heldSubjects.has(subjectId)),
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
    anchorDigests,
    shreddedSubjects,
    heldSubjects,
    deniedActors,
    unitOfWork,
    dispatcher,
    deps: {
      chainSegments: repo,
      hasher,
      anchors,
      subjectKeys,
      legalHolds,
      access,
      unitOfWork,
      dispatcher,
      clock,
      eventIds,
    },
    failNextSave: () => {
      failingSave.active = true;
    },
    setNow: (next) => {
      instant = new Date(next.getTime());
    },
  };
}

async function appendVia(
  world: World,
  overrides: Partial<AppendAuditRecordCommand> = {},
) {
  const result = await createAppendAuditRecordHandler(world.deps).handle(
    appendCommand(overrides),
  );
  if (!result.ok) {
    throw new Error('append must succeed in tests');
  }
  return result.value;
}

async function sealVia(world: World, chainId = 'payment') {
  world.setNow(new Date(baseTime.getTime() + 31 * dayMs));
  const command: SealChainSegmentCommand = {
    kind: 'command',
    name: 'seal-chain-segment',
    eventId: 'evt-seal-cmd',
    chainId,
  };
  const result = await createSealChainSegmentHandler(world.deps).handle(
    command,
  );
  if (!result.ok) {
    throw new Error('seal must succeed in tests');
  }
  return result.value;
}

async function expireSealedVia(world: World, segmentId: string) {
  const expired = await createExpireSealedSegmentHandler(world.deps).handle({
    kind: 'command',
    name: 'expire-sealed-segment',
    eventId: 'evt-expire-cmd',
    segmentId,
    legalClearance: 'case-2026-12-01',
  });
  if (!expired.ok) {
    throw new Error('expire must succeed in tests');
  }
  return expired.value;
}

async function seedSealedSegment(
  world: World,
  options: {
    readonly chainId: string;
    readonly sealedAt: Date;
    readonly retentionClass: RetentionClass;
    readonly subjectId?: string;
    readonly segmentNumber?: number;
    readonly previousSegmentDigest?: string;
  },
): Promise<string> {
  const segmentNumber = options.segmentNumber ?? 1;
  const opened = ChainSegment.open({
    chainId: options.chainId,
    segmentNumber,
    previousSegmentDigest: options.previousSegmentDigest ?? genesisDigest,
    openedAt: new Date(options.sealedAt.getTime() - dayMs),
  });
  if (!opened.ok) {
    throw new Error('fixture segment failed');
  }
  const appended = opened.value.append(
    {
      eventId: 'evt-seed-1',
      sourceContext: options.chainId,
      sourceEventId: `evt-seed-${segmentNumber}`,
      actorId: 'actor-1',
      action: 'seeded-action',
      subjectId: options.subjectId ?? 'org-1',
      retentionClass: options.retentionClass,
      occurredAt: new Date(options.sealedAt.getTime() - dayMs),
      appendedAt: new Date(options.sealedAt.getTime() - dayMs),
    },
    (value) => world.deps.hasher.hash(value),
  );
  if (!appended.ok) {
    throw new Error('fixture append failed');
  }
  const sealed = opened.value.seal(
    { eventId: 'evt-seed-seal', sealedAt: options.sealedAt },
    (value) => world.deps.hasher.hash(value),
  );
  if (!sealed.ok) {
    throw new Error('fixture seal failed');
  }
  world.anchorDigests.set(opened.value.id, sealed.value);
  const saved = await world.repo.save(opened.value, 0);
  if (!saved.ok) {
    throw new Error('fixture save failed');
  }
  return opened.value.id;
}

describe('append-audit-record', () => {
  it('appends the first source event into a fresh open segment', async () => {
    const world = createWorld();
    const outcome = await appendVia(world);

    expect(outcome).toMatchObject({
      applied: true,
      recordId: 'audit-record:payment:evt-1',
    });
    const openSegment = world.store.get(segmentKey('payment', 1));
    expect(openSegment?.state.records).toHaveLength(1);
    expect(openSegment?.state.records[0]).toMatchObject({
      sourceEventId: 'evt-1',
      retentionClass: 'financial',
      position: 1,
    });
    expect(world.dispatcher.events.map((event) => event.name)).toEqual([
      AuditTrailEvents.auditRecordAppended,
    ]);
  });

  it('replays the same source event without appending', async () => {
    const world = createWorld();
    const first = await appendVia(world);
    const replay = await appendVia(world);

    expect(first.applied).toBe(true);
    expect(replay).toMatchObject({ applied: false, recordId: first.recordId });
    const openSegment = world.store.get(segmentKey('payment', 1));
    expect(openSegment?.state.records).toHaveLength(1);
    expect(world.dispatcher.events).toHaveLength(1);
  });

  it('rejects an append onto an empty chain id', async () => {
    const world = createWorld();
    const result = await createAppendAuditRecordHandler(world.deps).handle(
      appendCommand({ chainId: '' }),
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.invalid-chain' },
    });
  });

  it('rejects an append whose actor is missing', async () => {
    const world = createWorld();
    const result = await createAppendAuditRecordHandler(world.deps).handle(
      appendCommand({ actorId: '' }),
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.invalid-actor' },
    });
  });

  it('reports a conflict when the segment changed before the save', async () => {
    const world = createWorld();
    await appendVia(world);
    world.failNextSave();
    const result = await createAppendAuditRecordHandler(world.deps).handle(
      appendCommand({
        eventId: 'evt-append-2',
        sourceEventId: 'evt-2',
      }),
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.version-conflict' },
    });
  });

  it('reports a conflict when a rollover loses the race', async () => {
    const world = createWorld();
    await appendVia(world);
    world.failNextSave();
    const result = await createAppendAuditRecordHandler(world.deps).handle(
      appendCommand({
        eventId: 'evt-append-2',
        sourceEventId: 'evt-2',
        retentionClass: 'other',
        action: 'read-action',
      }),
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.version-conflict' },
    });
    const first = world.store.get(segmentKey('payment', 1));
    expect(first?.state.digest).toBeNull();
    expect(world.anchorDigests.size).toBe(0);
  });

  it('seals the open segment on a class rollover and continues a new segment', async () => {
    const world = createWorld();
    await appendVia(world);
    const rolled = await appendVia(world, {
      eventId: 'evt-append-2',
      sourceEventId: 'evt-2',
      retentionClass: 'other',
      action: 'read-action',
    });

    expect(rolled.applied).toBe(true);
    const first = world.store.get(segmentKey('payment', 1));
    const second = world.store.get(segmentKey('payment', 2));
    expect(first?.state.digest).not.toBeNull();
    expect(first?.state.retentionClass).toBe('financial');
    expect(second?.state.retentionClass).toBe('other');
    expect(second?.state.records).toHaveLength(1);
    expect(second?.state.records[0]?.sourceEventId).toBe('evt-2');
    expect(second?.state.previousSegmentDigest).toBe(first?.state.digest);
    expect(world.anchorDigests.get('chain-segment:payment:1')).toBe(
      first?.state.digest,
    );
    expect(world.dispatcher.events.map((event) => event.name)).toEqual([
      AuditTrailEvents.auditRecordAppended,
      AuditTrailEvents.segmentSealed,
      AuditTrailEvents.auditRecordAppended,
    ]);
  });
});

describe('seal-chain-segment', () => {
  it('seals the open segment and anchors its digest', async () => {
    const world = createWorld();
    await appendVia(world);
    world.setNow(new Date(baseTime.getTime() + 31 * dayMs));
    const sealed = await sealVia(world);

    expect(sealed).toMatchObject({
      sealed: true,
      segmentId: 'chain-segment:payment:1',
    });
    const segment = world.store.get(segmentKey('payment', 1));
    expect(segment?.state.digest).toBe(sealed.digest);
    expect(world.anchorDigests.get('chain-segment:payment:1')).toBe(
      sealed.digest,
    );
    expect(world.dispatcher.events.map((event) => event.name)).toEqual([
      AuditTrailEvents.auditRecordAppended,
      AuditTrailEvents.segmentSealed,
    ]);
  });

  it('refuses a manual seal before the size or age policy is due', async () => {
    const world = createWorld();
    await appendVia(world);
    const result = await createSealChainSegmentHandler(world.deps).handle({
      kind: 'command',
      name: 'seal-chain-segment',
      eventId: 'evt-seal-cmd',
      chainId: 'payment',
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.seal-not-due' },
    });
    const segment = world.store.get(segmentKey('payment', 1));
    expect(segment?.state.digest).toBeNull();
  });

  it('reports nothing to seal without an open segment', async () => {
    const world = createWorld();
    const sealed = await sealVia(world);
    expect(sealed).toMatchObject({ sealed: false });
  });

  it('reports a conflict when sealing loses the race', async () => {
    const world = createWorld();
    await appendVia(world);
    world.setNow(new Date(baseTime.getTime() + 31 * dayMs));
    world.failNextSave();
    const result = await createSealChainSegmentHandler(world.deps).handle({
      kind: 'command',
      name: 'seal-chain-segment',
      eventId: 'evt-seal-cmd',
      chainId: 'payment',
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.version-conflict' },
    });
    const segment = world.store.get(segmentKey('payment', 1));
    expect(segment?.state.digest).toBeNull();
    expect(world.anchorDigests.size).toBe(0);
  });
});

describe('expire-sealed-segment', () => {
  const expireVia = async (
    world: World,
    overrides: Partial<ExpireSealedSegmentCommand> = {},
  ) => {
    const command: ExpireSealedSegmentCommand = {
      kind: 'command',
      name: 'expire-sealed-segment',
      eventId: 'evt-expire-cmd',
      segmentId: 'chain-segment:payment:1',
      legalClearance: 'case-2026-12-01',
      ...overrides,
    };
    return createExpireSealedSegmentHandler(world.deps).handle(command);
  };

  it('rejects expiry without a legal clearance', async () => {
    const world = createWorld();
    const result = await expireVia(world, { legalClearance: '  ' });
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.invalid-clearance' },
    });
  });

  it('refuses unknown segments', async () => {
    const world = createWorld();
    const result = await expireVia(world);
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.segment-not-found' },
    });
  });

  it('spares segments whose subject is under legal hold', async () => {
    const world = createWorld();
    await seedSealedSegment(world, {
      chainId: 'payment',
      sealedAt: new Date(baseTime.getTime() - 11 * tenYearsMs),
      retentionClass: 'financial',
      subjectId: 'org-held',
    });
    world.heldSubjects.add('org-held');
    const result = await expireVia(world);
    expect(result).toMatchObject({
      ok: true,
      value: { expired: false, segmentId: 'chain-segment:payment:1' },
    });
    const segment = world.store.get(segmentKey('payment', 1));
    expect(segment?.state.expiredAt).toBeNull();
  });

  it('refuses expiry before the class retention period', async () => {
    const world = createWorld();
    await seedSealedSegment(world, {
      chainId: 'payment',
      sealedAt: new Date(baseTime.getTime() - 365 * dayMs),
      retentionClass: 'financial',
    });
    const result = await expireVia(world);
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.retention-not-reached' },
    });
  });

  it('reports a conflict when expiring loses the race', async () => {
    const world = createWorld();
    await seedSealedSegment(world, {
      chainId: 'payment',
      sealedAt: new Date(baseTime.getTime() - tenYearsMs - dayMs),
      retentionClass: 'financial',
    });
    world.failNextSave();
    const result = await expireVia(world);
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.version-conflict' },
    });
    const segment = world.store.get(segmentKey('payment', 1));
    expect(segment?.state.expiredAt).toBeNull();
  });

  it('expires a sealed segment past the class retention', async () => {
    const world = createWorld();
    await seedSealedSegment(world, {
      chainId: 'payment',
      sealedAt: new Date(baseTime.getTime() - tenYearsMs - dayMs),
      retentionClass: 'financial',
    });
    const result = await expireVia(world);
    expect(result).toMatchObject({
      ok: true,
      value: { expired: true, segmentId: 'chain-segment:payment:1' },
    });
    const segment = world.store.get(segmentKey('payment', 1));
    expect(segment?.state.expiredAt).not.toBeNull();
    const record = segment === undefined ? undefined : segment.state.records[0];
    expect(record?.sourceEventId).toBe('evt-seed-1');
    expect(record?.recordHash).toMatch(/^h/);
    expect(record?.actorId).toBe('');
    expect(record?.fingerprint).toBe('');
    expect(world.dispatcher.events.map((event) => event.name)).toContain(
      AuditTrailEvents.segmentExpired,
    );
  });
});

describe('verify-audit-chain', () => {
  const verifyVia = async (
    world: World,
    overrides: Partial<VerifyAuditChainCommand> = {},
  ) => {
    const command: VerifyAuditChainCommand = {
      kind: 'command',
      name: 'verify-audit-chain',
      eventId: 'evt-verify-cmd',
      actorId: 'verifier-1',
      segmentId: 'chain-segment:payment:1',
      expectedSegmentSourceEventKeys: [],
      ...overrides,
    };
    return createVerifyAuditChainHandler(world.deps).handle(command);
  };

  it('verifies an intact open segment without an anchor', async () => {
    const world = createWorld();
    await appendVia(world);
    const eventsBefore = world.dispatcher.events.length;
    const result = await verifyVia(world);
    expect(result).toMatchObject({
      ok: true,
      value: { status: 'intact', missingSourceEventKeys: [] },
    });
    expect(world.dispatcher.events).toHaveLength(eventsBefore);
  });

  it('reports tampering inside an open segment', async () => {
    const world = createWorld();
    await appendVia(world);
    const stored = storedSegment(world, segmentKey('payment', 1));
    const tampered = stored.state.records.map((record, index) =>
      index === 0
        ? {
            ...record,
            fingerprint: recordFingerprint({
              ...record,
              actorId: 'actor-evil',
            }),
          }
        : record,
    );
    world.store.set(segmentKey('payment', 1), {
      state: { ...stored.state, records: tampered },
      version: stored.version,
    });
    const eventsBefore = world.dispatcher.events.length;
    const result = await verifyVia(world);
    expect(result).toMatchObject({
      ok: true,
      value: { status: 'broken', reason: 'record', position: 1 },
    });
    expect(
      world.dispatcher.events.slice(eventsBefore).map((event) => event.name),
    ).toEqual([AuditTrailEvents.auditChainBroken]);
  });

  it('refuses verification of an unknown segment', async () => {
    const world = createWorld();
    const result = await verifyVia(world, {
      segmentId: 'chain-segment:payment:9',
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.segment-not-found' },
    });
  });

  it('rejects a verify command without an actor', async () => {
    const world = createWorld();
    await appendVia(world);
    const result = await verifyVia(world, { actorId: '' });
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.invalid-actor' },
    });
  });

  it('refuses a verifier without access to the chain', async () => {
    const world = createWorld();
    await appendVia(world);
    world.deniedActors.add('verifier-1');
    const result = await verifyVia(world);
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'boundary.access-denied' },
    });
  });

  it('passes an intact sealed segment', async () => {
    const world = createWorld();
    await appendVia(world);
    await sealVia(world);
    const eventsBefore = world.dispatcher.events.length;
    const result = await verifyVia(world);
    expect(result).toMatchObject({
      ok: true,
      value: { status: 'intact', missingSourceEventKeys: [] },
    });
    expect(world.dispatcher.events).toHaveLength(eventsBefore);
  });

  it('reports tampering at the first broken record', async () => {
    const world = createWorld();
    await appendVia(world);
    await sealVia(world);
    const stored = storedSegment(world, segmentKey('payment', 1));
    const tampered = stored.state.records.map((record, index) =>
      index === 0
        ? {
            ...record,
            fingerprint: recordFingerprint({
              ...record,
              actorId: 'actor-evil',
            }),
          }
        : record,
    );
    world.store.set(segmentKey('payment', 1), {
      state: { ...stored.state, records: tampered },
      version: stored.version,
    });
    const eventsBefore = world.dispatcher.events.length;
    const result = await verifyVia(world);
    expect(result).toMatchObject({
      ok: true,
      value: { status: 'broken', reason: 'record', position: 1 },
    });
    expect(
      world.dispatcher.events.slice(eventsBefore).map((event) => event.name),
    ).toEqual([AuditTrailEvents.auditChainBroken]);
  });

  it('detects an internal rewrite via the anchor mismatch', async () => {
    const world = createWorld();
    await appendVia(world);
    await sealVia(world);
    const stored = storedSegment(world, segmentKey('payment', 1));
    const record = firstRecord(stored.state);
    const forgedFingerprint = recordFingerprint({
      ...record,
      actorId: 'actor-evil',
    });
    const forgedRecordHash = chainRecordHash(
      record.previousRecordHash,
      forgedFingerprint,
      toyHash,
    );
    const forgedDigest = segmentDigest(
      stored.state.segmentId,
      stored.state.previousSegmentDigest,
      stored.state.sealedAt ?? '',
      [forgedRecordHash],
      toyHash,
    );
    world.store.set(segmentKey('payment', 1), {
      state: {
        ...stored.state,
        records: [
          {
            ...record,
            actorId: 'actor-evil',
            fingerprint: forgedFingerprint,
            recordHash: forgedRecordHash,
          },
        ],
        digest: forgedDigest,
      },
      version: stored.version,
    });
    const eventsBefore = world.dispatcher.events.length;
    const result = await verifyVia(world);
    expect(result).toMatchObject({
      ok: true,
      value: { status: 'broken', reason: 'anchor' },
    });
    expect(
      world.dispatcher.events.slice(eventsBefore).map((event) => event.name),
    ).toEqual([AuditTrailEvents.auditChainBroken]);
  });

  it('reports completeness drift for missing source events', async () => {
    const world = createWorld();
    await appendVia(world);
    await appendVia(world, {
      eventId: 'evt-append-2',
      sourceEventId: 'evt-2',
    });
    await sealVia(world);
    const eventsBefore = world.dispatcher.events.length;
    const result = await verifyVia(world, {
      expectedSegmentSourceEventKeys: [
        'payment:evt-1',
        'payment:evt-2',
        'payment:evt-3',
      ],
    });
    expect(result).toMatchObject({
      ok: true,
      value: {
        status: 'intact',
        missingSourceEventKeys: ['payment:evt-3'],
      },
    });
    expect(
      world.dispatcher.events.slice(eventsBefore).map((event) => event.name),
    ).toEqual([AuditTrailEvents.auditCompletenessDrift]);
  });

  it('verifies an expired segment against its recomputed skeleton', async () => {
    const world = createWorld();
    const segmentId = await seedSealedSegment(world, {
      chainId: 'payment',
      sealedAt: new Date(baseTime.getTime() - tenYearsMs - dayMs),
      retentionClass: 'financial',
    });
    await expireSealedVia(world, segmentId);
    const result = await verifyVia(world, { segmentId });
    expect(result).toMatchObject({
      ok: true,
      value: { status: 'intact' },
    });
  });

  it('reports a broken digest when an expired skeleton hash was rewritten', async () => {
    const world = createWorld();
    const segmentId = await seedSealedSegment(world, {
      chainId: 'payment',
      sealedAt: new Date(baseTime.getTime() - tenYearsMs - dayMs),
      retentionClass: 'financial',
    });
    await expireSealedVia(world, segmentId);
    const stored = storedSegment(world, segmentKey('payment', 1));
    const rewritten = stored.state.records.map((record, index) => ({
      ...record,
      recordHash: index === 0 ? 'h-forged-skeleton' : record.recordHash,
    }));
    world.store.set(segmentKey('payment', 1), {
      state: { ...stored.state, records: rewritten },
      version: stored.version,
    });
    const eventsBefore = world.dispatcher.events.length;
    const result = await verifyVia(world, { segmentId });
    expect(result).toMatchObject({
      ok: true,
      value: { status: 'broken', reason: 'digest' },
    });
    expect(
      world.dispatcher.events.slice(eventsBefore).map((event) => event.name),
    ).toEqual([AuditTrailEvents.auditChainBroken]);
  });

  it('reports a broken state when the expired time was flipped early', async () => {
    const world = createWorld();
    const segmentId = await seedSealedSegment(world, {
      chainId: 'payment',
      sealedAt: new Date(baseTime.getTime() - tenYearsMs - dayMs),
      retentionClass: 'financial',
    });
    await expireSealedVia(world, segmentId);
    const stored = storedSegment(world, segmentKey('payment', 1));
    world.store.set(segmentKey('payment', 1), {
      state: {
        ...stored.state,
        expiredAt: new Date(baseTime.getTime() - 2 * dayMs).toISOString(),
      },
      version: stored.version,
    });
    const eventsBefore = world.dispatcher.events.length;
    const result = await verifyVia(world, { segmentId });
    expect(result).toMatchObject({
      ok: true,
      value: { status: 'broken', reason: 'state' },
    });
    expect(
      world.dispatcher.events.slice(eventsBefore).map((event) => event.name),
    ).toEqual([AuditTrailEvents.auditChainBroken]);
  });
});

describe('crypto-shred-subject', () => {
  const shredVia = async (
    world: World,
    overrides: Partial<CryptoShredSubjectCommand> = {},
  ) => {
    const command: CryptoShredSubjectCommand = {
      kind: 'command',
      name: 'crypto-shred-subject',
      eventId: 'evt-shred-cmd',
      chainId: 'payment',
      actorId: 'compliance-officer',
      subjectId: 'subject-1',
      legalClearance: 'case-2026-12-01',
      ...overrides,
    };
    return createCryptoShredSubjectHandler(world.deps).handle(command);
  };

  it('rejects shred without a legal clearance', async () => {
    const world = createWorld();
    const result = await shredVia(world, { legalClearance: '' });
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.invalid-clearance' },
    });
    expect(world.shreddedSubjects.size).toBe(0);
  });

  it('rejects a shred onto an empty chain id', async () => {
    const world = createWorld();
    const result = await shredVia(world, { chainId: '' });
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.invalid-chain' },
    });
    expect(world.shreddedSubjects.size).toBe(0);
  });

  it('drops the key, appends a security tombstone and emits subject-erased', async () => {
    const world = createWorld();
    const result = await shredVia(world);

    expect(result).toMatchObject({
      ok: true,
      value: { subjectId: 'subject-1' },
    });
    expect(world.shreddedSubjects.has('subject-1')).toBe(true);
    const openSegment = world.store.get(segmentKey('payment', 1));
    expect(openSegment?.state.retentionClass).toBe('security');
    expect(openSegment?.state.records[0]).toMatchObject({
      action: 'crypto-shred-subject',
      subjectId: 'subject-1',
      actorId: 'compliance-officer',
    });
    expect(world.dispatcher.events.map((event) => event.name)).toEqual([
      AuditTrailEvents.auditRecordAppended,
      AuditTrailEvents.subjectErased,
    ]);
  });
});
