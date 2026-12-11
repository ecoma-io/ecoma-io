import { describe, expect, it } from 'vitest';
import { ok } from '@workspace/business-primitives';
import type { Clock } from '@workspace/executor-primitives';
import {
  EarningsAccount,
  UsageAccount,
  type EarningsAccountRepository,
  type EarningsAccountState,
  type UsageAccountRepository,
  type UsageAccountState,
} from '@workspace/balance-management-business';
import type {
  TransactionEntry,
  TransactionFilter,
  TransactionLogPort,
} from './ports.ts';
import {
  createBalancesByOrgHandler,
  createLotsByOrgHandler,
  createTransactionsByOrgHandler,
  type QueryHandlerDeps,
} from './query-handlers.ts';

const settledAt = '2026-12-04T00:00:00.000Z';
const conversionOpenAt = new Date('2026-12-25T00:00:00.000Z');
const payoutDueAt = new Date('2027-01-01T00:00:00.000Z');

function usageRepo(
  seed: UsageAccountState | undefined,
): UsageAccountRepository {
  const records = new Map<string, UsageAccountState>();
  if (seed !== undefined) {
    records.set(seed.orgId, seed);
  }
  return {
    findById: async (orgId) => {
      const state = records.get(orgId);
      return state === undefined
        ? undefined
        : UsageAccount.reconstitute(state, 1);
    },
    save: async () => ok(undefined),
  };
}

function earningsRepo(
  seed: EarningsAccountState | undefined,
): EarningsAccountRepository {
  const records = new Map<string, EarningsAccountState>();
  if (seed !== undefined) {
    records.set(seed.providerOrgId, seed);
  }
  return {
    findById: async (providerOrgId) => {
      const state = records.get(providerOrgId);
      return state === undefined
        ? undefined
        : EarningsAccount.reconstitute(state, 1);
    },
    save: async () => ok(undefined),
  };
}

interface LogDouble extends TransactionLogPort {
  readonly calls: { orgId: string; filter?: TransactionFilter }[];
}

function logPort(entries: readonly TransactionEntry[]): LogDouble {
  const calls: { orgId: string; filter?: TransactionFilter }[] = [];
  return {
    calls,
    byOrg: async (orgId, filter) => {
      calls.push({ orgId, filter });
      return entries;
    },
  };
}

function world(
  usage?: UsageAccountState,
  earnings?: EarningsAccountState,
  log: LogDouble = logPort([]),
  now: Date = conversionOpenAt,
): QueryHandlerDeps {
  const clock: Clock = { now: () => new Date(now.getTime()) };
  return {
    usageAccounts: usageRepo(usage),
    earningsAccounts: earningsRepo(earnings),
    transactionLog: log,
    clock,
  };
}

function seededUsage(orgId: string, balance: number): UsageAccountState {
  const account = UsageAccount.open(orgId);
  if (balance < 0) {
    account.debitConsumption('usage-1', -balance, conversionOpenAt);
  } else {
    account.creditTopUp('pay-1', balance, conversionOpenAt);
  }
  return account.toState();
}

function seededEarnings(
  now: Date,
  hold = 0,
  converted = 0,
): EarningsAccountState {
  const account = EarningsAccount.open('acme-hq');
  account.recordLot(
    {
      eventId: 'settle-1',
      lotId: 'lot-1',
      settlementDate: settledAt,
      netAmount: 1000,
    },
    conversionOpenAt,
  );
  if (converted > 0) {
    account.convertLot({
      transferId: 'tr-1',
      lotId: 'lot-1',
      amount: converted,
      targetOrgId: 'acme-use',
      now,
    });
  }
  if (hold > 0) {
    account.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: hold },
      conversionOpenAt,
    );
  }
  return account.toState();
}

describe('balances-by-org handler', () => {
  it('reports zeros for an organization without accounts', async () => {
    const result = await createBalancesByOrgHandler(world()).handle({
      kind: 'query',
      name: 'balances-by-org',
      orgId: 'acme-use',
    });

    expect(result).toMatchObject({
      ok: true,
      value: {
        orgId: 'acme-use',
        usageBalance: 0,
        usageDebt: 0,
        earningBalance: 0,
        payableBalance: 0,
      },
    });
  });

  it('projects usage debt and payable earnings at the queried instant', async () => {
    const deps = world(
      seededUsage('acme-hq', -200),
      seededEarnings(payoutDueAt),
      logPort([]),
      payoutDueAt,
    );

    const result = await createBalancesByOrgHandler(deps).handle({
      kind: 'query',
      name: 'balances-by-org',
      orgId: 'acme-hq',
    });

    expect(result).toMatchObject({
      ok: true,
      value: {
        usageBalance: -200,
        usageDebt: 200,
        earningBalance: 1000,
        payableBalance: 1000,
      },
    });
  });
});

describe('transactions-by-org handler', () => {
  it('passes the org and filter through to the transaction log', async () => {
    const entries: readonly TransactionEntry[] = [
      {
        eventId: 'pay-1',
        name: 'balance-management:domain-event:top-up-credited',
        direction: 'in',
        amount: 500,
        occurredAt: '2026-12-11T00:00:00.000Z',
      },
    ];
    const log = logPort(entries);

    const result = await createTransactionsByOrgHandler(
      world(undefined, undefined, log),
    ).handle({
      kind: 'query',
      name: 'transactions-by-org',
      orgId: 'acme-use',
      filter: { directions: ['in'] },
    });

    expect(result).toMatchObject({
      ok: true,
      value: { orgId: 'acme-use', entries },
    });
    expect(log.calls).toEqual([
      { orgId: 'acme-use', filter: { directions: ['in'] } },
    ]);
  });
});

describe('lots-by-org handler', () => {
  it('reports no lots for an unknown provider', async () => {
    const result = await createLotsByOrgHandler(world()).handle({
      kind: 'query',
      name: 'lots-by-org',
      providerOrgId: 'acme-hq',
    });

    expect(result).toMatchObject({ ok: true, value: { lots: [] } });
  });

  it('derives maturity amounts from the settlement windows and holds', async () => {
    const deps = world(undefined, seededEarnings(conversionOpenAt, 200, 300));

    const atConversionOpen = await createLotsByOrgHandler(deps).handle({
      kind: 'query',
      name: 'lots-by-org',
      providerOrgId: 'acme-hq',
    });

    expect(atConversionOpen).toMatchObject({
      ok: true,
      value: {
        lots: [
          {
            lotId: 'lot-1',
            amount: 1000,
            convertedAmount: 300,
            heldAmount: 200,
            convertibleNow: 500,
            payableNow: 0,
            paidOut: false,
          },
        ],
      },
    });
  });

  it('exposes payable and convertible amounts only after their windows', async () => {
    const deps = world(
      undefined,
      seededEarnings(payoutDueAt),
      logPort([]),
      payoutDueAt,
    );

    const atPayoutDue = await createLotsByOrgHandler(deps).handle({
      kind: 'query',
      name: 'lots-by-org',
      providerOrgId: 'acme-hq',
    });

    expect(atPayoutDue).toMatchObject({
      ok: true,
      value: { lots: [{ convertibleNow: 1000, payableNow: 1000 }] },
    });
  });

  it('hides maturity amounts for a paid-out lot', async () => {
    const account = EarningsAccount.open('acme-hq');
    account.recordLot(
      {
        eventId: 'settle-1',
        lotId: 'lot-1',
        settlementDate: settledAt,
        netAmount: 1000,
      },
      conversionOpenAt,
    );
    account.payDueLots({ payoutBatchId: 'payout-1', now: payoutDueAt });
    const deps = world(undefined, account.toState(), logPort([]), payoutDueAt);

    const result = await createLotsByOrgHandler(deps).handle({
      kind: 'query',
      name: 'lots-by-org',
      providerOrgId: 'acme-hq',
    });

    expect(result).toMatchObject({
      ok: true,
      value: { lots: [{ paidOut: true, convertibleNow: 0, payableNow: 0 }] },
    });
  });
});
