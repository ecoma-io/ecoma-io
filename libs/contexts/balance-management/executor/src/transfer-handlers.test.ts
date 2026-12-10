import { describe, expect, it } from 'vitest';
import { createInMemoryUnitOfWork } from '@workspace/executor-primitives';
import type {
  Clock,
  DomainEventDispatcher,
} from '@workspace/executor-primitives';
import {
  EarningsAccount,
  UsageAccount,
  type EarningsAccountRepository,
  type UsageAccountRepository,
} from '@workspace/balance-management-business';
import type { OrgDirectoryPort } from './ports.ts';
import type { ConvertEarningCommand } from './commands.ts';
import {
  createConvertEarningHandler,
  createSettleClaimAdjustmentHandler,
  type TransferHandlerDeps,
} from './transfer-handlers.ts';

const settledAt = '2026-12-04T00:00:00.000Z';
const conversionOpenAt = new Date('2026-12-19T00:00:00.000Z');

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

function usageRepo(): UsageAccountRepository {
  const records = new Map<
    string,
    { state: ReturnType<UsageAccount['toState']>; version: number }
  >();
  return {
    findById: async (orgId) => {
      const record = records.get(orgId);
      return record === undefined
        ? undefined
        : UsageAccount.reconstitute(record.state, record.version);
    },
    save: async (account, expectedVersion) => {
      const state = account.toState();
      const stored = records.get(state.orgId);
      if (stored !== undefined && stored.version !== expectedVersion) {
        throw new Error('unexpected usage version conflict');
      }
      records.set(state.orgId, { state, version: account.version });
      return { ok: true, value: undefined };
    },
  };
}

function earningsRepo(): EarningsAccountRepository {
  const records = new Map<
    string,
    { state: ReturnType<EarningsAccount['toState']>; version: number }
  >();
  return {
    findById: async (providerOrgId) => {
      const record = records.get(providerOrgId);
      return record === undefined
        ? undefined
        : EarningsAccount.reconstitute(record.state, record.version);
    },
    save: async (account, expectedVersion) => {
      const state = account.toState();
      const stored = records.get(state.providerOrgId);
      if (stored !== undefined && stored.version !== expectedVersion) {
        throw new Error('unexpected earnings version conflict');
      }
      records.set(state.providerOrgId, { state, version: account.version });
      return { ok: true, value: undefined };
    },
  };
}

interface OrgStub {
  readonly status?: 'active' | 'suspended';
  readonly identity?: string;
}

function world(orgs: Record<string, OrgStub> = {}) {
  let instant = conversionOpenAt.getTime();
  const clock: Clock = { now: () => new Date(instant) };
  const usageAccounts = usageRepo();
  const earningsAccounts = earningsRepo();
  const unitOfWork = createInMemoryUnitOfWork();
  const dispatcher = recordingDispatcher();
  const directory: OrgDirectoryPort = {
    statusOf: async (orgId) => orgs[orgId]?.status ?? 'active',
    identityOf: async (orgId) => orgs[orgId]?.identity,
    roleOf: async () => 'owner',
  };
  const deps: TransferHandlerDeps = {
    usageAccounts,
    earningsAccounts,
    unitOfWork,
    dispatcher,
    orgDirectory: directory,
    clock,
  };
  return {
    deps,
    usageAccounts,
    earningsAccounts,
    dispatcher,
    setNow: (value: Date) => {
      instant = value.getTime();
    },
  };
}

async function seedLot(
  repo: EarningsAccountRepository,
  providerOrgId: string,
  heldAmount?: number,
): Promise<void> {
  const account = EarningsAccount.open(providerOrgId);
  account.recordLot(
    {
      eventId: `settle-${providerOrgId}`,
      lotId: 'lot-1',
      settlementDate: settledAt,
      netAmount: 1000,
    },
    conversionOpenAt,
  );
  if (heldAmount !== undefined) {
    account.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: heldAmount },
      conversionOpenAt,
    );
  }
  await repo.save(account, 0);
}

function convert(
  overrides: Partial<ConvertEarningCommand> = {},
): ConvertEarningCommand {
  return {
    kind: 'command',
    name: 'convert-earning',
    transferId: 'tr-1',
    providerOrgId: 'acme-hq',
    targetOrgId: 'acme-use',
    lotId: 'lot-1',
    amount: 400,
    ...overrides,
  };
}

describe('convert-earning handler', () => {
  it('moves the amount across both roots in one transaction', async () => {
    const { deps, usageAccounts, dispatcher } = world({
      'acme-hq': { identity: 'acme' },
      'acme-use': { identity: 'acme' },
    });
    await seedLot(deps.earningsAccounts, 'acme-hq');

    const result = await createConvertEarningHandler(deps).handle(convert());

    expect(result).toMatchObject({
      ok: true,
      value: { usageBalanceAfter: 400, earningBalance: 600 },
    });
    expect((await usageAccounts.findById('acme-use'))?.balance).toBe(400);
    expect(dispatcher.names).toHaveLength(2);
  });

  it('rejects an immature lot leaving the usage side untouched', async () => {
    const { deps, usageAccounts, dispatcher, setNow } = world({
      'acme-hq': { identity: 'acme' },
      'acme-use': { identity: 'acme' },
    });
    await seedLot(deps.earningsAccounts, 'acme-hq');
    setNow(new Date('2026-12-08T00:00:00.000Z'));

    const result = await createConvertEarningHandler(deps).handle(convert());

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'earnings.lot-not-mature' },
    });
    expect(await usageAccounts.findById('acme-use')).toBeUndefined();
    expect(dispatcher.names).toHaveLength(0);
  });

  it('blocks conversion across different ultimate identities', async () => {
    const { deps } = world({
      'acme-hq': { identity: 'acme' },
      'acme-use': { identity: 'other' },
    });

    const result = await createConvertEarningHandler(deps).handle(convert());

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'boundary.identity-mismatch' },
    });
  });

  it('replays the same transfer idempotently', async () => {
    const { deps, dispatcher } = world({
      'acme-hq': { identity: 'acme' },
      'acme-use': { identity: 'acme' },
    });
    await seedLot(deps.earningsAccounts, 'acme-hq');
    const handler = createConvertEarningHandler(deps);
    await handler.handle(convert());

    const replay = await handler.handle(convert());

    expect(replay).toMatchObject({
      ok: true,
      value: { usageBalanceAfter: 400, earningBalance: 600 },
    });
    expect(dispatcher.names).toHaveLength(2);
  });

  it('blocks conversion of the portion held by an open claim', async () => {
    const { deps } = world({
      'acme-hq': { identity: 'acme' },
      'acme-use': { identity: 'acme' },
    });
    await seedLot(deps.earningsAccounts, 'acme-hq', 600);

    const result = await createConvertEarningHandler(deps).handle(
      convert({ amount: 600 }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'earnings.insufficient-convertible' },
    });
  });
});

describe('settle-claim-adjustment handler', () => {
  it('moves the upheld amount back to the consumer and frees the hold', async () => {
    const { deps, usageAccounts, earningsAccounts } = world({
      'acme-hq': { identity: 'acme' },
      'acme-use': { identity: 'acme' },
    });
    await seedLot(deps.earningsAccounts, 'acme-hq', 600);

    const result = await createSettleClaimAdjustmentHandler(deps).handle({
      kind: 'command',
      name: 'settle-claim-adjustment',
      adjustmentId: 'adj-1',
      providerOrgId: 'acme-hq',
      consumerOrgId: 'acme-use',
      claimId: 'claim-1',
      upheldAmount: 250,
    });

    expect(result).toMatchObject({
      ok: true,
      value: { usageBalanceAfter: 250, earningBalance: 750 },
    });
    const earnings = await earningsAccounts.findById('acme-hq');
    expect(earnings?.holds).toEqual([
      { claimId: 'claim-1', lotId: 'lot-1', amount: 350 },
    ]);
    expect(earnings?.lots[0]).toMatchObject({ heldAmount: 350, amount: 750 });
    expect((await usageAccounts.findById('acme-use'))?.balance).toBe(250);
  });

  it('rejects a settlement exceeding the open hold', async () => {
    const { deps } = world({
      'acme-hq': { identity: 'acme' },
      'acme-use': { identity: 'acme' },
    });
    await seedLot(deps.earningsAccounts, 'acme-hq', 600);

    const result = await createSettleClaimAdjustmentHandler(deps).handle({
      kind: 'command',
      name: 'settle-claim-adjustment',
      adjustmentId: 'adj-1',
      providerOrgId: 'acme-hq',
      consumerOrgId: 'acme-use',
      claimId: 'claim-1',
      upheldAmount: 700,
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'earnings.adjustment-exceeds-hold' },
    });
  });

  it('blocks the settlement when either organization is suspended', async () => {
    const { deps } = world({
      'acme-hq': { identity: 'acme' },
      'acme-use': { status: 'suspended', identity: 'acme' },
    });

    const result = await createSettleClaimAdjustmentHandler(deps).handle({
      kind: 'command',
      name: 'settle-claim-adjustment',
      adjustmentId: 'adj-1',
      providerOrgId: 'acme-hq',
      consumerOrgId: 'acme-use',
      claimId: 'claim-1',
      upheldAmount: 250,
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'boundary.org-suspended' },
    });
  });
});
