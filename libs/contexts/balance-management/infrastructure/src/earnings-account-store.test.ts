import { describe, expect, it } from 'vitest';
import { createInMemoryUnitOfWork } from '@workspace/executor-primitives';
import { EarningsAccount } from '@workspace/balance-management-business';
import { createEarningsAccountRepository } from './earnings-account-store.ts';
import type { BalanceAccountRecord } from './usage-account-store.ts';

const occurredAt = new Date('2026-12-11T00:00:00.000Z');

describe('createEarningsAccountRepository', () => {
  it('round-trips lots, holds and version through the store', async () => {
    const unitOfWork = createInMemoryUnitOfWork<BalanceAccountRecord>();
    const repository = createEarningsAccountRepository(unitOfWork.store);
    const account = EarningsAccount.open('provider-1');
    account.recordLot(
      {
        eventId: 'evt-1',
        lotId: 'lot-1',
        settlementDate: '2026-12-04T00:00:00.000Z',
        netAmount: 1000,
      },
      occurredAt,
    );
    account.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 200 },
      occurredAt,
    );

    await unitOfWork.withTransaction(async () => repository.save(account, 0));

    const loaded = await repository.findById('provider-1');
    expect(loaded?.earningBalance).toBe(1000);
    expect(loaded?.holds).toEqual([
      { claimId: 'claim-1', lotId: 'lot-1', amount: 200 },
    ]);
    expect(loaded?.version).toBe(2);
  });

  it('rejects a stale expected version as a conflict', async () => {
    const unitOfWork = createInMemoryUnitOfWork<BalanceAccountRecord>();
    const repository = createEarningsAccountRepository(unitOfWork.store);
    const account = EarningsAccount.open('provider-1');
    account.recordLot(
      {
        eventId: 'evt-1',
        lotId: 'lot-1',
        settlementDate: '2026-12-04T00:00:00.000Z',
        netAmount: 1000,
      },
      occurredAt,
    );
    await unitOfWork.withTransaction(async () => repository.save(account, 0));

    const result = await unitOfWork.withTransaction(async () =>
      repository.save(account, 0),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'balance.version-conflict' },
    });
  });
});
