import { describe, expect, it } from 'vitest';
import { genesisDigest, type HashFunction } from './chain.ts';
import {
  ChainSegment,
  type AppendAuditRecordInput,
  type AuditRecordState,
  type OpenChainSegmentInput,
} from './chain-segment.ts';
import { AuditTrailEvents } from './events.ts';

const hash: HashFunction = (input) => {
  let state = 5381;
  for (const byte of Buffer.from(input, 'utf8')) {
    state = ((state * 33) ^ byte) >>> 0;
  }
  return `h${state.toString(16)}`;
};

const openedAt = new Date('2026-01-01T00:00:00.000Z');
const later = (seconds: number) =>
  new Date(openedAt.getTime() + seconds * 1000);
const afterTenYears = new Date(
  later(2).getTime() + 10 * 365 * 24 * 60 * 60 * 1000,
);

function openInput(
  overrides: Partial<OpenChainSegmentInput> = {},
): OpenChainSegmentInput {
  return {
    chainId: 'payment',
    segmentNumber: 1,
    previousSegmentDigest: genesisDigest,
    openedAt,
    ...overrides,
  };
}

function openSegment(
  overrides: Partial<OpenChainSegmentInput> = {},
): ChainSegment {
  const opened = ChainSegment.open(openInput(overrides));
  if (!opened.ok) {
    throw new Error('segment must open in tests');
  }
  return opened.value;
}

function appendInput(
  overrides: Partial<AppendAuditRecordInput> = {},
): AppendAuditRecordInput {
  return {
    eventId: 'evt-append-1',
    sourceContext: 'payment',
    sourceEventId: 'evt-1',
    actorId: 'actor-1',
    action: 'payment-succeeded',
    subjectId: 'org-1',
    retentionClass: 'financial',
    occurredAt: openedAt,
    appendedAt: later(1),
    ...overrides,
  };
}

function appendRecord(
  segment: ChainSegment,
  overrides: Partial<AppendAuditRecordInput> = {},
): AuditRecordState {
  const appended = segment.append(appendInput(overrides), hash);
  if (!appended.ok) {
    throw new Error('append must succeed in tests');
  }
  return appended.value;
}

function sealSegment(segment: ChainSegment, eventId = 'evt-seal-1'): string {
  const sealed = segment.seal({ eventId, sealedAt: later(2) }, hash);
  if (!sealed.ok) {
    throw new Error('seal must succeed in tests');
  }
  return sealed.value;
}

function expireSegment(segment: ChainSegment, eventId = 'evt-expire-1'): void {
  const expired = segment.expire({ eventId, expiredAt: afterTenYears });
  if (!expired.ok) {
    throw new Error('expire must succeed in tests');
  }
}

describe('chain segment opening', () => {
  it('rejects an unnamed chain', () => {
    const opened = ChainSegment.open(openInput({ chainId: '  ' }));
    expect(opened).toMatchObject({
      ok: false,
      error: { code: 'audit.invalid-chain' },
    });
  });

  it('rejects a non-positive segment number', () => {
    const opened = ChainSegment.open(openInput({ segmentNumber: 0 }));
    expect(opened).toMatchObject({
      ok: false,
      error: { code: 'audit.invalid-segment-number' },
    });
  });

  it('opens at version 1 without domain events', () => {
    const segment = openSegment();
    expect(segment.version).toBe(1);
    expect(segment.peekDomainEvents()).toEqual([]);
    expect(segment.isOpen).toBe(true);
    expect(segment.retentionClass).toBeNull();
  });
});

describe('audit record append', () => {
  it('adopts the class of the first record and links from the previous segment digest', () => {
    const segment = openSegment();
    const record = appendRecord(segment);
    expect(segment.retentionClass).toBe('financial');
    expect(record.position).toBe(1);
    expect(record.previousRecordHash).toBe(genesisDigest);
    expect(record.recordId).toBe('audit-record:payment:evt-1');
    expect(segment.version).toBe(2);
    const [event] = segment.peekDomainEvents();
    expect(event).toMatchObject({
      name: AuditTrailEvents.auditRecordAppended,
      aggregateId: segment.id,
      payload: {
        segmentId: segment.id,
        chainId: 'payment',
        recordId: 'audit-record:payment:evt-1',
        sourceEventId: 'evt-1',
        action: 'payment-succeeded',
        retentionClass: 'financial',
      },
    });
  });

  it('chains the second record onto the first', () => {
    const segment = openSegment();
    const first = appendRecord(segment);
    const second = appendRecord(segment, {
      eventId: 'evt-append-2',
      sourceEventId: 'evt-2',
    });
    expect(second.position).toBe(2);
    expect(second.previousRecordHash).toBe(first.recordHash);
    expect(second.recordHash).not.toBe(first.recordHash);
  });

  it('rejects an unknown retention class', () => {
    const segment = openSegment();
    const appended = segment.append(
      appendInput({ retentionClass: 'forever' as 'financial' }),
      hash,
    );
    expect(appended).toMatchObject({
      ok: false,
      error: { code: 'audit.invalid-retention-class' },
    });
  });

  it('rejects a mixed-class record in a classed segment', () => {
    const segment = openSegment();
    appendRecord(segment);
    const mixed = segment.append(
      appendInput({
        eventId: 'evt-append-2',
        sourceEventId: 'evt-2',
        retentionClass: 'other',
      }),
      hash,
    );
    expect(mixed).toMatchObject({
      ok: false,
      error: {
        code: 'audit.segment-mixed-class',
        details: { segmentClass: 'financial', incomingClass: 'other' },
      },
    });
  });

  it('rejects a duplicated source event inside the segment', () => {
    const segment = openSegment();
    appendRecord(segment);
    const replay = segment.append(appendInput(), hash);
    expect(replay).toMatchObject({
      ok: false,
      error: { code: 'audit.source-event-duplicated' },
    });
  });

  it('rejects a record without source identity or actor', () => {
    const segment = openSegment();
    expect(
      segment.append(appendInput({ sourceEventId: '  ' }), hash),
    ).toMatchObject({
      ok: false,
      error: { code: 'audit.invalid-source-event' },
    });
    expect(
      segment.append(
        appendInput({
          eventId: 'evt-append-3',
          sourceEventId: 'evt-3',
          actorId: '',
        }),
        hash,
      ),
    ).toMatchObject({
      ok: false,
      error: { code: 'audit.invalid-actor' },
    });
  });

  it('rejects an append on a sealed segment', () => {
    const segment = openSegment();
    appendRecord(segment);
    sealSegment(segment);
    const after = segment.append(
      appendInput({ eventId: 'evt-append-4', sourceEventId: 'evt-4' }),
      hash,
    );
    expect(after).toMatchObject({
      ok: false,
      error: { code: 'audit.segment-not-open' },
    });
  });
});

describe('chain segment seal', () => {
  it('records the digest and emits segment-sealed', () => {
    const segment = openSegment();
    appendRecord(segment);
    const digest = sealSegment(segment);
    expect(segment.isOpen).toBe(false);
    expect(segment.isSealed).toBe(true);
    expect(digest.length).toBeGreaterThan(0);
    const [appendedEvent, sealedEvent] = segment.peekDomainEvents();
    expect(sealedEvent).toMatchObject({
      name: AuditTrailEvents.segmentSealed,
      payload: {
        segmentId: segment.id,
        chainId: 'payment',
        digest,
        recordCount: 1,
      },
    });
    expect(appendedEvent?.name).toBe(AuditTrailEvents.auditRecordAppended);
  });

  it('refuses to seal twice', () => {
    const segment = openSegment();
    sealSegment(segment);
    const again = segment.seal(
      { eventId: 'evt-seal-2', sealedAt: later(3) },
      hash,
    );
    expect(again).toMatchObject({
      ok: false,
      error: { code: 'audit.segment-not-open' },
    });
  });
});

describe('chain segment expiry', () => {
  it('refuses an open segment', () => {
    const segment = openSegment();
    const expired = segment.expire({
      eventId: 'evt-expire-1',
      expiredAt: afterTenYears,
    });
    expect(expired).toMatchObject({
      ok: false,
      error: { code: 'audit.segment-not-sealed' },
    });
  });

  it('refuses expiry before the class retention period', () => {
    const segment = openSegment();
    appendRecord(segment);
    sealSegment(segment);
    const expired = segment.expire({
      eventId: 'evt-expire-1',
      expiredAt: new Date(later(2).getTime() + 365 * 24 * 60 * 60 * 1000),
    });
    expect(expired).toMatchObject({
      ok: false,
      error: { code: 'audit.retention-not-reached' },
    });
  });

  it('strips payloads past retention while keeping the hash skeleton', () => {
    const segment = openSegment();
    appendRecord(segment);
    sealSegment(segment);
    expireSegment(segment);
    expect(segment.isExpired).toBe(true);
    const [record] = segment.records;
    expect(record).toMatchObject({
      recordId: 'audit-record:payment:evt-1',
      sourceContext: 'payment',
      sourceEventId: 'evt-1',
      position: 1,
    });
    expect(record?.actorId).toBe('');
    expect(record?.action).toBe('');
    expect(record?.subjectId).toBe('');
    expect(record?.fingerprint).toBe('');
    expect(record?.recordHash.length).toBeGreaterThan(0);
    const [appendedEvent, sealedEvent, expiredEvent] =
      segment.peekDomainEvents();
    expect(expiredEvent).toMatchObject({
      name: AuditTrailEvents.segmentExpired,
      payload: {
        segmentId: segment.id,
        chainId: 'payment',
        retentionClass: 'financial',
        recordCount: 1,
      },
    });
    expect(sealedEvent?.name).toBe(AuditTrailEvents.segmentSealed);
    expect(appendedEvent?.name).toBe(AuditTrailEvents.auditRecordAppended);
  });

  it('refuses a second expiry', () => {
    const segment = openSegment();
    appendRecord(segment);
    sealSegment(segment);
    expireSegment(segment);
    const again = segment.expire({
      eventId: 'evt-expire-2',
      expiredAt: afterTenYears,
    });
    expect(again).toMatchObject({
      ok: false,
      error: { code: 'audit.segment-already-expired' },
    });
  });
});

describe('chain segment state roundtrip', () => {
  it('reconstitutes to the same state and version', () => {
    const segment = openSegment();
    appendRecord(segment);
    const digest = sealSegment(segment);
    const restored = ChainSegment.reconstitute(
      segment.toState(),
      segment.version,
    );
    expect(restored.toState()).toEqual(segment.toState());
    expect(restored.version).toBe(segment.version);
    expect(restored.isSealed).toBe(true);
    expect(restored.digest).toBe(digest);
  });
});

describe('chain segment surface', () => {
  it('exposes only the intended methods across the prototype chain', () => {
    const expected = new Set([
      'advanceVersion',
      'append',
      'constructor',
      'equals',
      'expire',
      'peekDomainEvents',
      'pullDomainEvents',
      'record',
      'seal',
      'toState',
    ]);
    const methods = new Set<string>();
    const segment = openSegment();
    let prototype: object | null = Object.getPrototypeOf(segment) as
      object | null;
    while (prototype !== null && prototype !== Object.prototype) {
      for (const key of Object.getOwnPropertyNames(prototype)) {
        const value: unknown = Reflect.get(segment, key);
        if (typeof value === 'function') {
          methods.add(key);
        }
      }
      prototype = Object.getPrototypeOf(prototype) as object | null;
    }
    expect([...methods].sort()).toEqual([...expected].sort());
  });
});
