import { describe, expect, it } from 'vitest';
import { domainError, err, ok } from '@workspace/business-primitives';
import { createInMemoryUnitOfWork } from '@workspace/executor-primitives';
import type { DomainEventDispatcher } from '@workspace/executor-primitives';
import { UsageAccount } from '@workspace/balance-management-business';
import { transact } from './transaction.ts';

const occurredAt = new Date('2026-12-11T00:00:00.000Z');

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

function creditedAccount(): UsageAccount {
  const account = UsageAccount.open('org-1');
  account.creditTopUp('evt-1', 500, occurredAt);
  return account;
}

describe('transact', () => {
  it('commits the outcome and dispatches the drained events on success', async () => {
    const unitOfWork = createInMemoryUnitOfWork();
    const dispatcher = recordingDispatcher();
    const account = creditedAccount();

    const result = await transact(unitOfWork, dispatcher, async () => ({
      outcome: ok({ balanceAfter: account.balance }),
      touched: [account],
    }));

    expect(result).toMatchObject({ ok: true, value: { balanceAfter: 500 } });
    expect(dispatcher.names).toHaveLength(1);
    expect(account.pullDomainEvents()).toHaveLength(0);
  });

  it('dispatches nothing when the outcome fails', async () => {
    const unitOfWork = createInMemoryUnitOfWork();
    const dispatcher = recordingDispatcher();
    const account = creditedAccount();

    const result = await transact(unitOfWork, dispatcher, async () => ({
      outcome: err(domainError('validation', 'usage.no-debt', 'No debt.')),
      touched: [account],
    }));

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'usage.no-debt' },
    });
    expect(dispatcher.names).toHaveLength(0);
    expect(account.pullDomainEvents()).toHaveLength(1);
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

  it('dispatches an empty batch when nothing was touched', async () => {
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
