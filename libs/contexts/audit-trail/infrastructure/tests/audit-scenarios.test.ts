import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ok } from '@workspace/business-primitives';
import type { DomainEvent } from '@workspace/business-primitives';
import { createInMemoryUnitOfWork } from '@workspace/executor-primitives';
import type { Clock } from '@workspace/executor-primitives';
import {
  ChainSegment,
  chainRecordHash,
  recordFingerprint,
  segmentDigest,
  type AuditRecordState,
  type ChainSegmentRecord,
  type ChainSegmentState,
} from '@workspace/audit-trail-business';
import {
  createAppendAuditRecordHandler,
  createCryptoShredSubjectHandler,
  createExpireSealedSegmentHandler,
  createReadAuditTrailHandler,
  createSealChainSegmentHandler,
  createVerifyAuditChainHandler,
  type AppendAuditRecordCommand,
  type AuditTrailDeps,
  type CryptoShredSubjectCommand,
  type ExpireSealedSegmentCommand,
  type SealChainSegmentCommand,
  type VerifyAuditChainCommand,
} from '@workspace/audit-trail-executor';
import { createInMemoryAnchorVault } from '../src/anchor-vault';
import { createInMemoryAuditAccess } from '../src/audit-access';
import {
  chainSegmentKey,
  createChainSegmentRepository,
} from '../src/chain-segment-store';
import { createInMemoryLegalHolds } from '../src/legal-hold-registry';
import { createInMemorySubjectKeyVault } from '../src/subject-key-vault';

const baseTime = new Date('2026-01-01T00:00:00.000Z');
const dayMs = 24 * 60 * 60 * 1000;
const segmentMaxAgeMs = 30 * dayMs;
const sealedAtTime = () =>
  new Date(baseTime.getTime() + segmentMaxAgeMs + dayMs);

const sha256 = (input: string): string =>
  createHash('sha256').update(input).digest('hex');

interface World {
  readonly store: ReturnType<
    typeof createInMemoryUnitOfWork<ChainSegmentRecord>
  >['store'];
  readonly unitOfWork: ReturnType<
    typeof createInMemoryUnitOfWork<ChainSegmentRecord>
  >;
  readonly chainSegments: ReturnType<typeof createChainSegmentRepository>;
  readonly anchorDigests: ReadonlyMap<string, string>;
  readonly shreddedSubjects: ReadonlySet<string>;
  readonly events: DomainEvent[];
  readonly deps: AuditTrailDeps;
  setNow(instant: Date): void;
}

function createWorld(
  options: { legalHoldSubjects?: readonly string[] } = {},
): World {
  const unitOfWork = createInMemoryUnitOfWork<ChainSegmentRecord>();
  const anchorVault = createInMemoryAnchorVault();
  const keyVault = createInMemorySubjectKeyVault();
  const chainSegments = createChainSegmentRepository(unitOfWork.store);
  const legalHolds = createInMemoryLegalHolds(options.legalHoldSubjects ?? []);
  const access = createInMemoryAuditAccess();
  const events: DomainEvent[] = [];
  let instant = new Date(baseTime.getTime());
  const clock: Clock = { now: () => new Date(instant.getTime()) };
  let generatedEventIds = 0;
  const eventIds = () => {
    generatedEventIds += 1;
    return `evt-gen-${generatedEventIds}`;
  };
  const deps: AuditTrailDeps = {
    chainSegments,
    hasher: { hash: sha256 },
    anchors: anchorVault.anchors,
    subjectKeys: keyVault.keys,
    legalHolds,
    access,
    unitOfWork,
    dispatcher: {
      dispatch: async (batch) => {
        events.push(...batch);
      },
    },
    clock,
    eventIds,
  };
  return {
    store: unitOfWork.store,
    unitOfWork,
    chainSegments,
    anchorDigests: anchorVault.digests,
    shreddedSubjects: keyVault.shreddedSubjects,
    events,
    deps,
    setNow: (next) => {
      instant = new Date(next.getTime());
    },
  };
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
  const command: SealChainSegmentCommand = {
    kind: 'command',
    name: 'seal-chain-segment',
    eventId: 'evt-seal-cmd',
    chainId,
  };
  world.setNow(new Date(baseTime.getTime() + segmentMaxAgeMs + dayMs));
  const result = await createSealChainSegmentHandler(world.deps).handle(
    command,
  );
  if (!result.ok) {
    throw new Error('seal must succeed in tests');
  }
  return result.value;
}

async function expireVia(
  world: World,
  overrides: Partial<ExpireSealedSegmentCommand> = {},
) {
  const command: ExpireSealedSegmentCommand = {
    kind: 'command',
    name: 'expire-sealed-segment',
    eventId: 'evt-expire-cmd',
    segmentId: 'chain-segment:payment:1',
    legalClearance: 'case-2026-12-01',
    ...overrides,
  };
  return createExpireSealedSegmentHandler(world.deps).handle(command);
}

async function verifyVia(
  world: World,
  overrides: Partial<VerifyAuditChainCommand> = {},
) {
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
}

async function shredVia(
  world: World,
  overrides: Partial<CryptoShredSubjectCommand> = {},
) {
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
}

async function storedSegment(
  world: World,
  segmentNumber: number,
): Promise<ChainSegmentRecord> {
  const record = await world.chainSegments.bySegmentId(
    `chain-segment:payment:${segmentNumber}`,
  );
  if (record === undefined) {
    throw new Error('segment must exist in tests');
  }
  return record;
}

function firstRecordOf(state: ChainSegmentState): AuditRecordState {
  const record = state.records[0];
  if (record === undefined) {
    throw new Error('record must exist in tests');
  }
  return record;
}

async function reconstitutedSegment(
  world: World,
  segmentNumber: number,
): Promise<ChainSegment> {
  const stored = await storedSegment(world, segmentNumber);
  return ChainSegment.reconstitute(stored.state, stored.version);
}

async function tamperSegment(
  world: World,
  segmentNumber: number,
  mutate: (state: ChainSegmentState) => ChainSegmentState,
): Promise<void> {
  const record = await world.chainSegments.bySegmentId(
    `chain-segment:payment:${segmentNumber}`,
  );
  if (record === undefined) {
    throw new Error('segment must exist in tests');
  }
  const outcome = await world.unitOfWork.withTransaction(async () => {
    world.store.set(chainSegmentKey('payment', segmentNumber), {
      state: mutate(record.state),
      version: record.version,
    });
    return ok({ tampered: true });
  });
  if (!outcome.ok) {
    throw new Error('tamper commit failed');
  }
}

describe('append audit records over the real repository', () => {
  it('replays the same source event without appending twice', async () => {
    const world = createWorld();
    const first = await appendVia(world);
    const replay = await appendVia(world);

    expect(first.applied).toBe(true);
    expect(replay).toMatchObject({ applied: false, recordId: first.recordId });
    const openSegment = world.store.get(chainSegmentKey('payment', 1));
    expect(openSegment?.state.records).toHaveLength(1);
    expect(openSegment?.state.records[0]?.recordHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('seals on a class rollover and chains the new segment to the anchored digest', async () => {
    const world = createWorld();
    await appendVia(world);
    const rolled = await appendVia(world, {
      eventId: 'evt-append-2',
      sourceEventId: 'evt-2',
      retentionClass: 'other',
      action: 'read-action',
    });

    expect(rolled.applied).toBe(true);
    const first = world.store.get(chainSegmentKey('payment', 1));
    const second = world.store.get(chainSegmentKey('payment', 2));
    expect(first?.state.digest).not.toBeNull();
    expect(world.anchorDigests.get('chain-segment:payment:1')).toBe(
      first?.state.digest,
    );
    expect(second?.state.retentionClass).toBe('other');
    expect(second?.state.previousSegmentDigest).toBe(first?.state.digest);
  });

  it('rejects a stale save over the real repository', async () => {
    const world = createWorld();
    await appendVia(world);
    const aggregate = await reconstitutedSegment(world, 1);
    const result = await world.chainSegments.save(aggregate, 99);
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.version-conflict' },
    });
  });
});

describe('anchor vault over the real adapter', () => {
  it('pins a digest once and refuses a different digest for the same segment', async () => {
    const vault = createInMemoryAnchorVault();

    const first = await vault.anchors.write('chain-segment:payment:1', 'd1');
    const replay = await vault.anchors.write('chain-segment:payment:1', 'd1');
    const conflicting = await vault.anchors.write(
      'chain-segment:payment:1',
      'd2',
    );

    expect(first).toMatchObject({ ok: true, value: undefined });
    expect(replay).toMatchObject({ ok: true, value: undefined });
    expect(conflicting).toMatchObject({
      ok: false,
      error: {
        code: 'audit.anchor-conflict',
        details: { segmentId: 'chain-segment:payment:1', existingDigest: 'd1' },
      },
    });
    expect(vault.digests.get('chain-segment:payment:1')).toBe('d1');
  });
});

describe('read-audit-trail over the real repository', () => {
  it('returns the segment views and logs the read into its own chain', async () => {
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
            recordCount: 1,
          },
        ],
      },
    });
    const readRecord = await world.chainSegments.bySourceEvent(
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
  });
});

describe('verify-audit-chain over the real repository', () => {
  it('detects payload tampering at the broken position', async () => {
    const world = createWorld();
    await appendVia(world);
    await appendVia(world, {
      eventId: 'evt-append-2',
      sourceEventId: 'evt-2',
    });
    await sealVia(world);
    await tamperSegment(world, 1, (state) => ({
      ...state,
      records: state.records.map((entry, index) =>
        index === 1 ? { ...entry, actorId: 'actor-evil' } : entry,
      ),
    }));
    const result = await verifyVia(world);

    expect(result).toMatchObject({
      ok: true,
      value: { status: 'broken', reason: 'record', position: 2 },
    });
    expect(world.events.map((event) => event.name)).toEqual([
      'audit-trail:domain-event:audit-record-appended',
      'audit-trail:domain-event:audit-record-appended',
      'audit-trail:domain-event:segment-sealed',
      'audit-trail:domain-event:audit-chain-broken',
    ]);
  });

  it('detects an internally consistent rewrite through the anchor', async () => {
    const world = createWorld();
    await appendVia(world);
    await sealVia(world);
    const stored = await storedSegment(world, 1);
    const original = firstRecordOf(stored.state);
    const forgedFingerprint = recordFingerprint({
      ...original,
      actorId: 'actor-evil',
    });
    const forgedRecordHash = chainRecordHash(
      original.previousRecordHash,
      forgedFingerprint,
      sha256,
    );
    const forgedDigest = segmentDigest(
      stored.state.segmentId,
      stored.state.previousSegmentDigest,
      stored.state.sealedAt ?? '',
      [forgedRecordHash],
      sha256,
    );
    await tamperSegment(world, 1, (state) => ({
      ...state,
      digest: forgedDigest,
      records: [
        {
          ...original,
          actorId: 'actor-evil',
          fingerprint: forgedFingerprint,
          recordHash: forgedRecordHash,
        },
      ],
    }));
    const result = await verifyVia(world);

    expect(result).toMatchObject({
      ok: true,
      value: { status: 'broken', reason: 'anchor' },
    });
  });

  it('reports completeness drift for missing source events', async () => {
    const world = createWorld();
    await appendVia(world);
    await appendVia(world, {
      eventId: 'evt-append-2',
      sourceEventId: 'evt-2',
    });
    await sealVia(world);
    const eventsBefore = world.events.length;
    const result = await verifyVia(world, {
      expectedSegmentSourceEventKeys: ['payment:evt-1', 'payment:evt-3'],
    });

    expect(result).toMatchObject({
      ok: true,
      value: {
        status: 'intact',
        missingSourceEventKeys: ['payment:evt-3'],
      },
    });
    expect(world.events.slice(eventsBefore).map((event) => event.name)).toEqual(
      ['audit-trail:domain-event:audit-completeness-drift'],
    );
  });
});

describe('expire sealed segments over the real adapters', () => {
  it('expires an other-class segment past 90 days and keeps the chain verifiable', async () => {
    const world = createWorld();
    await appendVia(world, { retentionClass: 'other', action: 'read-action' });
    await sealVia(world);
    world.setNow(new Date(sealedAtTime().getTime() + 91 * dayMs));
    const result = await expireVia(world);

    expect(result).toMatchObject({
      ok: true,
      value: { expired: true, segmentId: 'chain-segment:payment:1' },
    });
    expect(world.anchorDigests.get('chain-segment:payment:1')).toBeDefined();
    const verified = await verifyVia(world);
    expect(verified).toMatchObject({
      ok: true,
      value: { status: 'intact' },
    });
    const segment = world.store.get(chainSegmentKey('payment', 1));
    expect(segment?.state.records[0]?.actorId).toBe('');
    expect(segment?.state.records[0]?.fingerprint).toBe('');
  });

  it('refuses expiry of a financial segment before ten years', async () => {
    const world = createWorld();
    await appendVia(world);
    await sealVia(world);
    world.setNow(new Date(sealedAtTime().getTime() + 365 * dayMs));
    const result = await expireVia(world);

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.retention-not-reached' },
    });
  });

  it('spares a segment whose subject is under legal hold', async () => {
    const world = createWorld({ legalHoldSubjects: ['org-1'] });
    await appendVia(world);
    await sealVia(world);
    world.setNow(new Date(sealedAtTime().getTime() + 11 * 365 * dayMs));
    const result = await expireVia(world);

    expect(result).toMatchObject({
      ok: true,
      value: { expired: false, segmentId: 'chain-segment:payment:1' },
    });
    const segment = world.store.get(chainSegmentKey('payment', 1));
    expect(segment?.state.expiredAt).toBeNull();
  });
});

describe('crypto-shred over the real adapters', () => {
  it('rejects shred without a legal clearance', async () => {
    const world = createWorld();
    const result = await shredVia(world, { legalClearance: ' ' });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.invalid-clearance' },
    });
    expect(world.shreddedSubjects.size).toBe(0);
  });

  it('drops the key, appends a security tombstone and keeps the chain intact', async () => {
    const world = createWorld();
    await appendVia(world);
    const result = await shredVia(world);

    expect(result).toMatchObject({
      ok: true,
      value: { subjectId: 'subject-1' },
    });
    expect(world.shreddedSubjects.has('subject-1')).toBe(true);
    const firstSegment = world.store.get(chainSegmentKey('payment', 1));
    expect(firstSegment?.state.retentionClass).toBe('financial');
    expect(firstSegment?.state.digest).not.toBeNull();
    expect(world.anchorDigests.get('chain-segment:payment:1')).toBe(
      firstSegment?.state.digest,
    );
    const tombstoneSegment = world.store.get(chainSegmentKey('payment', 2));
    expect(tombstoneSegment?.state.retentionClass).toBe('security');
    expect(tombstoneSegment?.state.records).toHaveLength(1);
    expect(tombstoneSegment?.state.records[0]).toMatchObject({
      action: 'crypto-shred-subject',
      subjectId: 'subject-1',
      actorId: 'compliance-officer',
    });
    expect(tombstoneSegment?.state.previousSegmentDigest).toBe(
      firstSegment?.state.digest,
    );
    const verified = await verifyVia(world, {
      segmentId: 'chain-segment:payment:1',
    });
    expect(verified).toMatchObject({ ok: true, value: { status: 'intact' } });
    const tombstoneVerified = await verifyVia(world, {
      segmentId: 'chain-segment:payment:2',
    });
    expect(tombstoneVerified).toMatchObject({
      ok: true,
      value: { status: 'intact' },
    });
  });

  it('refuses a manual seal before the seal policy is due', async () => {
    const world = createWorld();
    await appendVia(world);
    const command: SealChainSegmentCommand = {
      kind: 'command',
      name: 'seal-chain-segment',
      eventId: 'evt-seal-early',
      chainId: 'payment',
    };
    const result = await createSealChainSegmentHandler(world.deps).handle(
      command,
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.seal-not-due' },
    });
    expect(world.anchorDigests.size).toBe(0);
  });
});
