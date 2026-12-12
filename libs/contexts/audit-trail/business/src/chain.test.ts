import { describe, expect, it } from 'vitest';
import {
  chainRecordHash,
  genesisDigest,
  recordFingerprint,
  segmentDigest,
  verifySegment,
  type ChainRecordInput,
  type HashFunction,
} from './chain.ts';

const hash: HashFunction = (input) => {
  let state = 5381;
  for (const byte of Buffer.from(input, 'utf8')) {
    state = ((state * 33) ^ byte) >>> 0;
  }
  return `h${state.toString(16)}`;
};

const sealedAt = '2026-01-02T00:00:00.000Z';
const financialDeadline = '2036-01-02T00:00:00.000Z';

function recordInput(
  overrides: Partial<ChainRecordInput> = {},
): ChainRecordInput {
  const base = {
    recordId: 'payment:evt-1',
    sourceContext: 'payment',
    sourceEventId: 'evt-1',
    actorId: 'actor-1',
    action: 'payment-succeeded',
    subjectId: 'org-1',
    retentionClass: 'financial',
    occurredAt: '2026-01-01T00:00:00.000Z',
    appendedAt: '2026-01-01T00:00:01.000Z',
    position: 1,
    previousRecordHash: genesisDigest,
  };
  const fingerprint = recordFingerprint({
    ...base,
    ...overrides,
  });
  return { ...base, fingerprint, recordHash: 'h1', ...overrides };
}

describe('record fingerprint', () => {
  it('is deterministic for identical inputs', () => {
    expect(recordFingerprint(recordInput())).toBe(
      recordFingerprint(recordInput()),
    );
  });

  it('changes when a payload field changes', () => {
    expect(recordFingerprint(recordInput())).not.toBe(
      recordFingerprint(recordInput({ actorId: 'actor-2' })),
    );
  });
});

describe('record hash linking', () => {
  it('hashes the previous hash together with the fingerprint', () => {
    const fingerprint = recordFingerprint(recordInput());
    expect(chainRecordHash(genesisDigest, fingerprint, hash)).toBe(
      hash(`${genesisDigest}\n${fingerprint}`),
    );
    expect(chainRecordHash('prev', fingerprint, hash)).not.toBe(
      chainRecordHash(genesisDigest, fingerprint, hash),
    );
  });
});

describe('segment digest', () => {
  it('binds segment identity, previous digest, seal time and record hashes', () => {
    const digest = segmentDigest(
      'audit-trail:1',
      genesisDigest,
      sealedAt,
      ['h1'],
      hash,
    );
    expect(digest).toBe(
      hash(JSON.stringify(['audit-trail:1', genesisDigest, sealedAt, 'h1'])),
    );
    expect(
      segmentDigest('audit-trail:1', genesisDigest, sealedAt, ['h2'], hash),
    ).not.toBe(digest);
    expect(
      segmentDigest(
        'audit-trail:1',
        genesisDigest,
        '2026-01-03T00:00:00.000Z',
        ['h1'],
        hash,
      ),
    ).not.toBe(digest);
  });
});

describe('segment verification', () => {
  const sealedRecords = (overrides: Partial<ChainRecordInput> = {}) => {
    const first = recordInput(overrides);
    const firstFingerprint = recordFingerprint(first);
    const firstHash = chainRecordHash(genesisDigest, firstFingerprint, hash);
    const second = recordInput({
      ...overrides,
      recordId: 'payment:evt-2',
      sourceEventId: 'evt-2',
      position: 2,
      previousRecordHash: firstHash,
    });
    const secondFingerprint = recordFingerprint(second);
    const secondHash = chainRecordHash(firstHash, secondFingerprint, hash);
    const records = [
      { ...first, fingerprint: firstFingerprint, recordHash: firstHash },
      { ...second, fingerprint: secondFingerprint, recordHash: secondHash },
    ];
    const digest = segmentDigest(
      'audit-trail:1',
      genesisDigest,
      sealedAt,
      [firstHash, secondHash],
      hash,
    );
    return { records, digest };
  };

  const verify = (
    records: readonly ChainRecordInput[],
    digest: string | null,
    anchorDigest: string | undefined,
    expiredAt: string | null = null,
  ) =>
    verifySegment({
      segmentId: 'audit-trail:1',
      previousSegmentDigest: genesisDigest,
      retentionClass: 'financial',
      digest,
      sealedAt: digest === null ? null : sealedAt,
      expiredAt,
      anchorDigest,
      records,
      hash,
    });

  it('passes an intact sealed segment', () => {
    const { records, digest } = sealedRecords();
    expect(verify(records, digest, digest)).toEqual({
      status: 'intact',
    });
  });

  it('passes an intact open segment without an anchor', () => {
    const { records } = sealedRecords();
    expect(verify(records, null, undefined)).toEqual({
      status: 'intact',
    });
  });

  it('fails on a tampered record of an open segment', () => {
    const { records } = sealedRecords();
    const tampered = records.map((record, index) =>
      index === 1
        ? {
            ...record,
            fingerprint: recordFingerprint({
              ...record,
              actorId: 'actor-evil',
            }),
          }
        : record,
    );
    expect(verify(tampered, null, undefined)).toEqual({
      status: 'broken',
      reason: 'record',
      position: 2,
    });
  });

  it('fails at the tampered position', () => {
    const { records, digest } = sealedRecords();
    const tampered = records.map((record, index) =>
      index === 1
        ? {
            ...record,
            fingerprint: recordFingerprint({
              ...record,
              actorId: 'actor-evil',
            }),
          }
        : record,
    );
    expect(verify(tampered, digest, digest)).toEqual({
      status: 'broken',
      reason: 'record',
      position: 2,
    });
  });

  it('fails on a broken previous-hash link', () => {
    const { records, digest } = sealedRecords();
    const relinked = records.map((record, index) =>
      index === 1 ? { ...record, previousRecordHash: 'h-fake' } : record,
    );
    expect(verify(relinked, digest, digest)).toEqual({
      status: 'broken',
      reason: 'record',
      position: 2,
    });
  });

  it('fails on a position gap', () => {
    const { records, digest } = sealedRecords();
    const gapped = records.map((record, index) =>
      index === 1 ? { ...record, position: 3 } : record,
    );
    expect(verify(gapped, digest, digest)).toEqual({
      status: 'broken',
      reason: 'record',
      position: 2,
    });
  });

  it('fails when the stored digest was rewritten', () => {
    const { records, digest } = sealedRecords();
    const rewritten = segmentDigest(
      'audit-trail:1',
      genesisDigest,
      sealedAt,
      ['h-forged'],
      hash,
    );
    expect(verify(records, rewritten, digest)).toEqual({
      status: 'broken',
      reason: 'digest',
    });
  });

  it('fails when the anchor is missing', () => {
    const { records, digest } = sealedRecords();
    expect(verify(records, digest, undefined)).toEqual({
      status: 'broken',
      reason: 'anchor',
    });
  });

  it('fails when the anchor does not match the stored digest', () => {
    const { records, digest } = sealedRecords();
    expect(verify(records, digest, 'h-external')).toEqual({
      status: 'broken',
      reason: 'anchor',
    });
  });

  it('fails when the sealed time inside the digest was rewritten', () => {
    const { records } = sealedRecords();
    const relocated = segmentDigest(
      'audit-trail:1',
      genesisDigest,
      '2026-06-02T00:00:00.000Z',
      records.map((record) => record.recordHash),
      hash,
    );
    expect(verify(records, relocated, relocated)).toEqual({
      status: 'broken',
      reason: 'digest',
    });
  });

  it('passes an intact expired skeleton against recomputed hashes', () => {
    const { records, digest } = sealedRecords();
    const skeletons = records.map((record) => ({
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
    expect(verify(skeletons, digest, digest, financialDeadline)).toEqual({
      status: 'intact',
    });
  });

  it('fails when an expired skeleton hash was rewritten', () => {
    const { records, digest } = sealedRecords();
    const skeletons = records.map((record, index) => ({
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
      recordHash: index === 1 ? 'h-forged' : record.recordHash,
    }));
    expect(verify(skeletons, digest, digest, financialDeadline)).toEqual({
      status: 'broken',
      reason: 'digest',
    });
  });

  it('fails when an expired segment lost its stored digest', () => {
    const { records } = sealedRecords();
    const skeletons = records.map((record) => ({
      ...record,
      actorId: '',
      action: '',
      subjectId: '',
      occurredAt: '',
      appendedAt: '',
      fingerprint: '',
    }));
    expect(verify(skeletons, null, undefined, financialDeadline)).toEqual({
      status: 'broken',
      reason: 'state',
    });
  });

  it('fails when the expired time was flipped before the retention deadline', () => {
    const { records, digest } = sealedRecords();
    const skeletons = records.map((record) => ({
      ...record,
      actorId: '',
      action: '',
      subjectId: '',
      occurredAt: '',
      appendedAt: '',
      fingerprint: '',
    }));
    expect(
      verify(skeletons, digest, digest, '2026-01-03T00:00:00.000Z'),
    ).toEqual({
      status: 'broken',
      reason: 'state',
    });
  });

  it('fails when an expired segment carries an unknown retention class', () => {
    const { records, digest } = sealedRecords();
    const skeletons = records.map((record) => ({
      ...record,
      actorId: '',
      action: '',
      subjectId: '',
      occurredAt: '',
      appendedAt: '',
      fingerprint: '',
    }));
    const result = verifySegment({
      segmentId: 'audit-trail:1',
      previousSegmentDigest: genesisDigest,
      retentionClass: 'temporary',
      digest,
      sealedAt,
      expiredAt: financialDeadline,
      anchorDigest: digest,
      records: skeletons,
      hash,
    });
    expect(result).toEqual({
      status: 'broken',
      reason: 'state',
    });
  });

  it('fails when an expired anchor does not match the stored digest', () => {
    const { records, digest } = sealedRecords();
    const skeletons = records.map((record) => ({
      ...record,
      actorId: '',
      action: '',
      subjectId: '',
      occurredAt: '',
      appendedAt: '',
      fingerprint: '',
    }));
    expect(verify(skeletons, digest, 'h-external', financialDeadline)).toEqual({
      status: 'broken',
      reason: 'anchor',
    });
  });
});
