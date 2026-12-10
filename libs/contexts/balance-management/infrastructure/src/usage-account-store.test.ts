import { describe, expect, it } from 'vitest';
import { createInMemoryUnitOfWork } from '@workspace/executor-primitives';
import { UsageAccount } from '@workspace/balance-management-business';
import {
  createUsageAccountRepository,
  type BalanceAccountRecord,
} from './usage-account-store.ts';

const occurredAt = new Date('2026-12-11T00:00:00.000Z');

function preparedAccount(): UsageAccount {
  const account = UsageAccount.open('org-1');
  account.creditTopUp('evt-1', 500, occurredAt);
  return account;
}

describe('createUsageAccountRepository', () => {
  it('round-trips state and version through the store', async () => {
    const unitOfWork = createInMemoryUnitOfWork<BalanceAccountRecord>();
    const repository = createUsageAccountRepository(unitOfWork.store);
    const account = preparedAccount();

    await unitOfWork.withTransaction(async () => {
      const saved = await repository.save(account, 0);
      expect(saved.ok).toBe(true);
      return saved;
    });

    const loaded = await repository.findById('org-1');
    expect(loaded?.balance).toBe(500);
    expect(loaded?.version).toBe(1);
  });

  it('returns undefined for an unknown account', async () => {
    const unitOfWork = createInMemoryUnitOfWork<BalanceAccountRecord>();
    const repository = createUsageAccountRepository(unitOfWork.store);

    expect(await repository.findById('org-x')).toBeUndefined();
  });

  it('rejects a stale expected version as a conflict', async () => {
    const unitOfWork = createInMemoryUnitOfWork<BalanceAccountRecord>();
    const repository = createUsageAccountRepository(unitOfWork.store);
    const account = preparedAccount();
    await unitOfWork.withTransaction(async () => repository.save(account, 0));

    const replay = UsageAccount.reconstitute(account.toState(), 1);
    const result = await unitOfWork.withTransaction(async () =>
      repository.save(replay, 0),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'balance.version-conflict' },
    });
  });

  it('rejects the first save of an existing record at version 0', async () => {
    const unitOfWork = createInMemoryUnitOfWork<BalanceAccountRecord>();
    const repository = createUsageAccountRepository(unitOfWork.store);
    const account = preparedAccount();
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
