import { describe, expect, it } from 'vitest';
import { domainError, err, ok } from '@workspace/business-primitives';
import { createInMemoryUnitOfWork } from '@workspace/executor-primitives';
import type {
  Clock,
  DomainEventDispatcher,
} from '@workspace/executor-primitives';
import {
  UsageAccount,
  type UsageAccountRepository,
  type UsageAccountState,
} from '@workspace/balance-management-business';
import type { OrgDirectoryPort } from './ports.ts';
import type { CreditTopUpCommand } from './commands.ts';
import {
  createChargeOffDebtHandler,
  createCreditRefundHandler,
  createCreditRewardHandler,
  createCreditTopUpHandler,
  createDebitConsumptionHandler,
  type UsageHandlerDeps,
} from './usage-handlers.ts';

const occurredAt = new Date('2026-12-11T00:00:00.000Z');
const clock: Clock = { now: () => new Date(occurredAt.getTime()) };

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

interface UsageRepoDouble extends UsageAccountRepository {
  failNextSave(): void;
}

function usageRepo(): UsageRepoDouble {
  const records = new Map<
    string,
    { state: UsageAccountState; version: number }
  >();
  let failNext = false;
  return {
    findById: async (orgId) => {
      const record = records.get(orgId);
      return record === undefined
        ? undefined
        : UsageAccount.reconstitute(record.state, record.version);
    },
    save: async (account, expectedVersion) => {
      const stored = records.get(account.toState().orgId);
      if (
        failNext ||
        (stored !== undefined && stored.version !== expectedVersion)
      ) {
        failNext = false;
        return err(
          domainError('conflict', 'balance.version-conflict', 'Stale version.'),
        );
      }
      records.set(account.toState().orgId, {
        state: account.toState(),
        version: account.version,
      });
      return ok(undefined);
    },
    failNextSave: () => {
      failNext = true;
    },
  };
}

function directory(status = 'active'): OrgDirectoryPort {
  return {
    statusOf: async () => (status === 'suspended' ? 'suspended' : 'active'),
    identityOf: async () => 'acme',
    roleOf: async () => 'owner',
  };
}

function world(ports: OrgDirectoryPort = directory()) {
  const repo = usageRepo();
  const unitOfWork = createInMemoryUnitOfWork();
  const dispatcher = recordingDispatcher();
  const deps: UsageHandlerDeps = {
    usageAccounts: repo,
    unitOfWork,
    dispatcher,
    orgDirectory: ports,
    clock,
  };
  return { deps, repo, dispatcher };
}

function topUp(
  eventId: string,
  amount: number,
  orgId = 'acme-use',
): CreditTopUpCommand {
  return { kind: 'command', name: 'credit-top-up', eventId, orgId, amount };
}

describe('usage command handlers', () => {
  it('opens an account and credits the top-up', async () => {
    const { deps, repo } = world();

    const result = await createCreditTopUpHandler(deps).handle(
      topUp('pay-1', 500),
    );

    expect(result).toMatchObject({ ok: true, value: { balanceAfter: 500 } });
    expect((await repo.findById('acme-use'))?.balance).toBe(500);
  });

  it('replays the same eventId idempotently', async () => {
    const { deps, repo, dispatcher } = world();
    const handler = createCreditTopUpHandler(deps);
    await handler.handle(topUp('pay-1', 500));

    const replay = await handler.handle(topUp('pay-1', 500));

    expect(replay).toMatchObject({ ok: true, value: { balanceAfter: 500 } });
    expect((await repo.findById('acme-use'))?.balance).toBe(500);
    expect(dispatcher.names).toHaveLength(1);
  });

  it('blocks a suspended organization before touching the balance', async () => {
    const { deps, repo, dispatcher } = world(directory('suspended'));

    const result = await createCreditTopUpHandler(deps).handle(
      topUp('pay-1', 500),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'boundary.org-suspended' },
    });
    expect(await repo.findById('acme-use')).toBeUndefined();
    expect(dispatcher.names).toHaveLength(0);
  });

  it('rejects a non-positive amount', async () => {
    const { deps } = world();

    const result = await createCreditTopUpHandler(deps).handle(
      topUp('pay-1', 0),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'usage.invalid-amount' },
    });
  });

  it('credits rewards and refunds into the same balance', async () => {
    const { deps } = world();

    const rewarded = await createCreditRewardHandler(deps).handle({
      kind: 'command',
      name: 'credit-reward',
      eventId: 'reward-1',
      orgId: 'acme-use',
      amount: 120,
    });
    const refunded = await createCreditRefundHandler(deps).handle({
      kind: 'command',
      name: 'credit-refund',
      eventId: 'refund-1',
      orgId: 'acme-use',
      amount: 80,
    });

    expect(rewarded).toMatchObject({ ok: true, value: { balanceAfter: 120 } });
    expect(refunded).toMatchObject({ ok: true, value: { balanceAfter: 200 } });
  });

  it('debits consumption into usage debt', async () => {
    const { deps } = world();
    await createCreditTopUpHandler(deps).handle(topUp('pay-1', 500));

    const debited = await createDebitConsumptionHandler(deps).handle({
      kind: 'command',
      name: 'debit-consumption',
      eventId: 'usage-1',
      orgId: 'acme-use',
      amount: 700,
    });

    expect(debited).toMatchObject({ ok: true, value: { balanceAfter: -200 } });
  });

  it('charges off the whole debt once and rejects a second charge-off', async () => {
    const { deps } = world();
    await createDebitConsumptionHandler(deps).handle({
      kind: 'command',
      name: 'debit-consumption',
      eventId: 'usage-1',
      orgId: 'acme-use',
      amount: 300,
    });
    const handler = createChargeOffDebtHandler(deps);

    const chargedOff = await handler.handle({
      kind: 'command',
      name: 'charge-off-debt',
      eventId: 'close-1',
      orgId: 'acme-use',
    });
    const repeated = await handler.handle({
      kind: 'command',
      name: 'charge-off-debt',
      eventId: 'close-2',
      orgId: 'acme-use',
    });

    expect(chargedOff).toMatchObject({
      ok: true,
      value: { absorbedAmount: 300 },
    });
    expect(repeated).toMatchObject({
      ok: false,
      error: { code: 'usage.no-debt' },
    });
  });

  it('surfaces a repository conflict without dispatching events', async () => {
    const { deps, repo, dispatcher } = world();
    repo.failNextSave();

    const result = await createCreditTopUpHandler(deps).handle(
      topUp('pay-1', 500),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'balance.version-conflict' },
    });
    expect(dispatcher.names).toHaveLength(0);
  });
});
