import { describe, expect, it } from 'vitest';
import { domainError, err, ok } from '@workspace/business-primitives';
import { createInMemoryUnitOfWork } from '@workspace/executor-primitives';
import type { DomainEventDispatcher } from '@workspace/executor-primitives';
import { ChainSegment } from '@workspace/audit-trail-business';
import { transact } from './transaction.ts';

const openedAt = new Date('2026-12-12T10:00:00.000Z');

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

function openedSegment(): ChainSegment {
  const opened = ChainSegment.open({
    chainId: 'payment',
    segmentNumber: 1,
    previousSegmentDigest: '',
    openedAt,
  });
  if (!opened.ok) {
    throw new Error('fixture segment failed');
  }
  const segment = opened.value;
  const appended = segment.append(
    {
      eventId: 'evt-1',
      sourceContext: 'payment',
      sourceEventId: 'evt-1',
      actorId: 'actor-1',
      action: 'payment-succeeded',
      subjectId: 'org-1',
      retentionClass: 'financial',
      occurredAt: openedAt,
      appendedAt: openedAt,
    },
    (value) => `h${value.length}`,
  );
  if (!appended.ok) {
    throw new Error('fixture append failed');
  }
  return segment;
}

describe('transact', () => {
  it('commits the outcome and dispatches the drained events on success', async () => {
    const unitOfWork = createInMemoryUnitOfWork();
    const dispatcher = recordingDispatcher();
    const segment = openedSegment();

    const result = await transact(unitOfWork, dispatcher, async () => ({
      outcome: ok({ segmentId: segment.id }),
      touched: [segment],
    }));

    expect(result).toMatchObject({
      ok: true,
      value: { segmentId: 'chain-segment:payment:1' },
    });
    expect(dispatcher.names).toEqual([
      'audit-trail:domain-event:audit-record-appended',
    ]);
    expect(segment.pullDomainEvents()).toHaveLength(0);
  });

  it('dispatches nothing when the outcome fails', async () => {
    const unitOfWork = createInMemoryUnitOfWork();
    const dispatcher = recordingDispatcher();
    const segment = openedSegment();

    const result = await transact(unitOfWork, dispatcher, async () => ({
      outcome: err(
        domainError('validation', 'audit.invalid-chain', 'Bad chain.'),
      ),
      touched: [segment],
    }));

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'audit.invalid-chain' },
    });
    expect(dispatcher.names).toHaveLength(0);
  });

  it('propagates a unit-of-work failure without dispatching', async () => {
    const unitOfWork = createInMemoryUnitOfWork();
    const dispatcher = recordingDispatcher();

    const run = transact(unitOfWork, dispatcher, async () => {
      throw new Error('journal broke');
    });

    await expect(run).rejects.toThrow('journal broke');
    expect(dispatcher.names).toHaveLength(0);
  });

  it('dispatches nothing when nothing was touched', async () => {
    const unitOfWork = createInMemoryUnitOfWork();
    const dispatcher = recordingDispatcher();

    const result = await transact(unitOfWork, dispatcher, async () => ({
      outcome: ok(undefined),
      touched: [],
    }));

    expect(result).toMatchObject({ ok: true });
    expect(dispatcher.names).toHaveLength(0);
  });
});
