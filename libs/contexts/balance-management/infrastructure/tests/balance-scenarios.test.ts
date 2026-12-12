import { describe, expect, it } from 'vitest';
import type { Clock } from '@workspace/executor-primitives';
import { createInMemoryUnitOfWork } from '@workspace/executor-primitives';
import {
  createBalancesByOrgHandler,
  createChargeOffDebtHandler,
  createConvertEarningHandler,
  createCreditRefundHandler,
  createCreditRewardHandler,
  createCreditTopUpHandler,
  createDebitConsumptionHandler,
  createHoldLotForClaimHandler,
  createLotsByOrgHandler,
  createPayOutDueEarningsHandler,
  createRecordSettlementLotHandler,
  createReleaseLotHoldHandler,
  createSettleClaimAdjustmentHandler,
  createTransactionsByOrgHandler,
  type ChargeOffDebtCommand,
  type ConvertEarningCommand,
  type CreditRefundCommand,
  type CreditRewardCommand,
  type CreditTopUpCommand,
  type DebitConsumptionCommand,
  type HoldLotForClaimCommand,
  type PayOutDueEarningsCommand,
  type RecordSettlementLotCommand,
  type ReleaseLotHoldCommand,
  type SettleClaimAdjustmentCommand,
} from '@workspace/balance-management-executor';
import { createEarningsAccountRepository } from '../src/earnings-account-store';
import {
  createInMemoryKycStatus,
  createInMemoryOrgDirectory,
  type KycFixture,
  type OrgFixture,
} from '../src/org-directory';
import { createTransactionLog } from '../src/transaction-log';
import {
  createUsageAccountRepository,
  type BalanceAccountRecord,
} from '../src/usage-account-store';

const settlementDate = '2026-12-04T00:00:00.000Z';
const claimWindowOpen = new Date('2026-12-08T00:00:00.000Z');
const convertibleAt = new Date('2026-12-25T00:00:00.000Z');
const payoutDueAt = new Date('2027-01-01T00:00:00.000Z');

interface World {
  readonly creditTopUp: (
    command: CreditTopUpCommand,
  ) => Promise<{ ok: boolean; value?: { balanceAfter: number } }>;
  readonly creditReward: (
    command: CreditRewardCommand,
  ) => Promise<{ ok: boolean; value?: { balanceAfter: number } }>;
  readonly creditRefund: (
    command: CreditRefundCommand,
  ) => Promise<{ ok: boolean; value?: { balanceAfter: number } }>;
  readonly debitConsumption: (
    command: DebitConsumptionCommand,
  ) => Promise<{ ok: boolean; value?: { balanceAfter: number } }>;
  readonly chargeOffDebt: (
    command: ChargeOffDebtCommand,
  ) => Promise<{ ok: boolean; value?: { absorbedAmount: number } }>;
  readonly recordLot: (
    command: RecordSettlementLotCommand,
  ) => Promise<{ ok: boolean; value?: { earningBalance: number } }>;
  readonly holdLot: (
    command: HoldLotForClaimCommand,
  ) => Promise<{ ok: boolean }>;
  readonly releaseHold: (
    command: ReleaseLotHoldCommand,
  ) => Promise<{ ok: boolean }>;
  readonly convertEarning: (command: ConvertEarningCommand) => Promise<{
    ok: boolean;
    value?: { usageBalanceAfter: number; earningBalance: number };
  }>;
  readonly settleClaim: (command: SettleClaimAdjustmentCommand) => Promise<{
    ok: boolean;
    value?: { usageBalanceAfter: number; earningBalance: number };
  }>;
  readonly payOutDue: (command: PayOutDueEarningsCommand) => Promise<{
    ok: boolean;
    value?: { entries: readonly { lotId: string; amount: number }[] };
  }>;
  readonly balances: (orgId: string) => Promise<{
    usageBalance: number;
    usageDebt: number;
    earningBalance: number;
    payableBalance: number;
  }>;
  readonly transactions: (
    orgId: string,
  ) => Promise<
    readonly { eventId: string; direction: string; amount: number }[]
  >;
  readonly lots: (providerOrgId: string) => Promise<
    readonly {
      lotId: string;
      convertibleNow: number;
      payableNow: number;
      heldAmount: number;
      paidOut: boolean;
    }[]
  >;
  readonly setNow: (instant: Date) => void;
}

function createWorld(
  orgs: readonly OrgFixture[] = [],
  kyc: readonly KycFixture[] = [],
): World {
  const unitOfWork = createInMemoryUnitOfWork<BalanceAccountRecord>();
  const usageAccounts = createUsageAccountRepository(unitOfWork.store);
  const earningsAccounts = createEarningsAccountRepository(unitOfWork.store);
  const orgDirectory = createInMemoryOrgDirectory(orgs);
  const kycStatus = createInMemoryKycStatus(kyc);
  const transactionLog = createTransactionLog();
  let instant = new Date('2026-12-11T00:00:00.000Z');
  const clock: Clock = {
    now: () => new Date(instant.getTime()),
  };
  const usageDeps = {
    usageAccounts,
    unitOfWork,
    dispatcher: transactionLog,
    orgDirectory,
    clock,
  };
  const earningsDeps = {
    earningsAccounts,
    unitOfWork,
    dispatcher: transactionLog,
    orgDirectory,
    kyc: kycStatus,
    clock,
  };
  const transferDeps = {
    usageAccounts,
    earningsAccounts,
    unitOfWork,
    dispatcher: transactionLog,
    orgDirectory,
    clock,
  };
  const queryDeps = {
    usageAccounts,
    earningsAccounts,
    transactionLog,
    clock,
  };
  const creditTopUpHandler = createCreditTopUpHandler(usageDeps);
  const creditRewardHandler = createCreditRewardHandler(usageDeps);
  const creditRefundHandler = createCreditRefundHandler(usageDeps);
  const debitConsumptionHandler = createDebitConsumptionHandler(usageDeps);
  const chargeOffDebtHandler = createChargeOffDebtHandler(usageDeps);
  const recordLotHandler = createRecordSettlementLotHandler(earningsDeps);
  const holdLotHandler = createHoldLotForClaimHandler(earningsDeps);
  const releaseHoldHandler = createReleaseLotHoldHandler(earningsDeps);
  const convertEarningHandler = createConvertEarningHandler(transferDeps);
  const settleClaimHandler = createSettleClaimAdjustmentHandler(transferDeps);
  const payOutDueHandler = createPayOutDueEarningsHandler(earningsDeps);
  const balancesHandler = createBalancesByOrgHandler(queryDeps);
  const transactionsHandler = createTransactionsByOrgHandler(queryDeps);
  const lotsHandler = createLotsByOrgHandler(queryDeps);
  return {
    creditTopUp: (command) => creditTopUpHandler.handle(command),
    creditReward: (command) => creditRewardHandler.handle(command),
    creditRefund: (command) => creditRefundHandler.handle(command),
    debitConsumption: (command) => debitConsumptionHandler.handle(command),
    chargeOffDebt: (command) => chargeOffDebtHandler.handle(command),
    recordLot: (command) => recordLotHandler.handle(command),
    holdLot: (command) => holdLotHandler.handle(command),
    releaseHold: (command) => releaseHoldHandler.handle(command),
    convertEarning: (command) => convertEarningHandler.handle(command),
    settleClaim: (command) => settleClaimHandler.handle(command),
    payOutDue: (command) => payOutDueHandler.handle(command),
    balances: async (orgId) => {
      const result = await balancesHandler.handle({
        kind: 'query',
        name: 'balances-by-org',
        orgId,
      });
      if (!result.ok) {
        throw new Error(`balances-by-org failed: ${result.error.code}`);
      }
      return result.value;
    },
    transactions: async (orgId) => {
      const result = await transactionsHandler.handle({
        kind: 'query',
        name: 'transactions-by-org',
        orgId,
      });
      if (!result.ok) {
        throw new Error(`transactions-by-org failed: ${result.error.code}`);
      }
      return result.value.entries;
    },
    lots: async (providerOrgId) => {
      const result = await lotsHandler.handle({
        kind: 'query',
        name: 'lots-by-org',
        providerOrgId,
      });
      if (!result.ok) {
        throw new Error(`lots-by-org failed: ${result.error.code}`);
      }
      return result.value.lots;
    },
    setNow: (value) => {
      instant = value;
    },
  };
}

const defaultOrgs: OrgFixture[] = [
  { orgId: 'acme-hq', status: 'active', identity: 'acme', role: 'owner' },
  { orgId: 'acme-use', status: 'active', identity: 'acme', role: 'owner' },
  {
    orgId: 'other-hq',
    status: 'active',
    identity: 'other',
    role: 'owner',
  },
];

const payoutKyc: KycFixture[] = [{ orgId: 'acme-hq', status: 'verified' }];

async function providerWithLot(world: World, netAmount = 1000) {
  const recorded = await world.recordLot({
    kind: 'command',
    name: 'record-settlement-lot',
    eventId: 'settle-1',
    providerOrgId: 'acme-hq',
    lotId: 'lot-1',
    settlementDate,
    netAmount,
  });
  expect(recorded.ok).toBe(true);
}

describe('usage balance journeys', () => {
  it('tops up, consumes into debt, then repays through the next top-up', async () => {
    const world = createWorld(defaultOrgs);

    const toppedUp = await world.creditTopUp({
      kind: 'command',
      name: 'credit-top-up',
      eventId: 'pay-1',
      orgId: 'acme-use',
      amount: 500,
    });
    expect(toppedUp).toMatchObject({ ok: true, value: { balanceAfter: 500 } });

    const overSpent = await world.debitConsumption({
      kind: 'command',
      name: 'debit-consumption',
      eventId: 'usage-1',
      orgId: 'acme-use',
      amount: 700,
    });
    expect(overSpent).toMatchObject({
      ok: true,
      value: { balanceAfter: -200 },
    });

    expect(await world.balances('acme-use')).toEqual({
      orgId: 'acme-use',
      usageBalance: -200,
      usageDebt: 200,
      earningBalance: 0,
      payableBalance: 0,
    });

    const repaid = await world.creditTopUp({
      kind: 'command',
      name: 'credit-top-up',
      eventId: 'pay-2',
      orgId: 'acme-use',
      amount: 200,
    });
    expect(repaid).toMatchObject({ ok: true, value: { balanceAfter: 0 } });
    expect((await world.balances('acme-use')).usageDebt).toBe(0);
  });

  it('rewards and refunds flow into the usage balance', async () => {
    const world = createWorld(defaultOrgs);

    const rewarded = await world.creditReward({
      kind: 'command',
      name: 'credit-reward',
      eventId: 'reward-1',
      orgId: 'acme-use',
      amount: 120,
    });
    expect(rewarded).toMatchObject({ ok: true, value: { balanceAfter: 120 } });

    const refunded = await world.creditRefund({
      kind: 'command',
      name: 'credit-refund',
      eventId: 'refund-1',
      orgId: 'acme-use',
      amount: 80,
    });
    expect(refunded).toMatchObject({ ok: true, value: { balanceAfter: 200 } });
  });

  it('charges off the remaining debt when the consumer walks away', async () => {
    const world = createWorld(defaultOrgs);
    await world.debitConsumption({
      kind: 'command',
      name: 'debit-consumption',
      eventId: 'usage-1',
      orgId: 'acme-use',
      amount: 300,
    });

    const chargedOff = await world.chargeOffDebt({
      kind: 'command',
      name: 'charge-off-debt',
      eventId: 'close-1',
      orgId: 'acme-use',
    });

    expect(chargedOff).toMatchObject({
      ok: true,
      value: { absorbedAmount: 300 },
    });
    expect((await world.balances('acme-use')).usageBalance).toBe(0);
  });

  it('replays the same top-up idempotently', async () => {
    const world = createWorld(defaultOrgs);
    const command: CreditTopUpCommand = {
      kind: 'command',
      name: 'credit-top-up',
      eventId: 'pay-1',
      orgId: 'acme-use',
      amount: 500,
    };

    await world.creditTopUp(command);
    const replay = await world.creditTopUp(command);

    expect(replay).toMatchObject({ ok: true, value: { balanceAfter: 500 } });
    expect((await world.transactions('acme-use')).length).toBe(1);
  });
});

describe('earnings journeys', () => {
  it('records a settlement lot and exposes its maturity state', async () => {
    const world = createWorld(defaultOrgs);
    await providerWithLot(world, 900);
    world.setNow(claimWindowOpen);

    const beforeMaturity = await world.lots('acme-hq');
    expect(beforeMaturity[0]).toMatchObject({
      lotId: 'lot-1',
      convertibleNow: 0,
      payableNow: 0,
      paidOut: false,
    });

    world.setNow(convertibleAt);
    const matured = await world.lots('acme-hq');
    expect(matured[0]).toMatchObject({ convertibleNow: 900, payableNow: 0 });
  });

  it('pays out due lots only after T+28 with verified KYC', async () => {
    const world = createWorld(defaultOrgs, payoutKyc);
    await providerWithLot(world, 1000);

    const early = await world.payOutDue({
      kind: 'command',
      name: 'pay-out-due-earnings',
      payoutBatchId: 'payout-1',
      providerOrgId: 'acme-hq',
    });
    expect(early).toMatchObject({ ok: true, value: { entries: [] } });

    world.setNow(payoutDueAt);
    const paid = await world.payOutDue({
      kind: 'command',
      name: 'pay-out-due-earnings',
      payoutBatchId: 'payout-2',
      providerOrgId: 'acme-hq',
    });
    expect(paid).toMatchObject({
      ok: true,
      value: { entries: [{ lotId: 'lot-1', amount: 1000 }] },
    });
    expect((await world.lots('acme-hq'))[0]?.paidOut).toBe(true);
    expect((await world.balances('acme-hq')).payableBalance).toBe(0);
  });

  it('blocks payout while KYC is unverified', async () => {
    const world = createWorld(defaultOrgs);
    await providerWithLot(world, 1000);
    world.setNow(payoutDueAt);

    const blocked = await world.payOutDue({
      kind: 'command',
      name: 'pay-out-due-earnings',
      payoutBatchId: 'payout-1',
      providerOrgId: 'acme-hq',
    });

    expect(blocked).toMatchObject({
      ok: false,
      error: { code: 'boundary.kyc-unverified' },
    });
    expect((await world.lots('acme-hq'))[0]?.paidOut).toBe(false);
  });
});

describe('conversion journeys', () => {
  it('converts a matured lot into the owner usage balance atomically', async () => {
    const world = createWorld(defaultOrgs);
    await providerWithLot(world, 1000);
    world.setNow(convertibleAt);

    const converted = await world.convertEarning({
      kind: 'command',
      name: 'convert-earning',
      transferId: 'tr-1',
      providerOrgId: 'acme-hq',
      targetOrgId: 'acme-use',
      lotId: 'lot-1',
      amount: 400,
    });

    expect(converted).toMatchObject({
      ok: true,
      value: { usageBalanceAfter: 400, earningBalance: 600 },
    });
    expect((await world.balances('acme-use')).usageBalance).toBe(400);
    const statement = await world.transactions('acme-use');
    expect(statement[0]).toMatchObject({ direction: 'in', amount: 400 });
    const providerStatement = await world.transactions('acme-hq');
    expect(providerStatement[0]).toMatchObject({
      direction: 'in',
      amount: 1000,
    });
    expect(providerStatement[1]).toMatchObject({
      direction: 'out',
      amount: 400,
    });
  });

  it('rejects conversion before the lot is twenty-one days mature', async () => {
    const world = createWorld(defaultOrgs);
    await providerWithLot(world, 1000);
    world.setNow(claimWindowOpen);

    const rejected = await world.convertEarning({
      kind: 'command',
      name: 'convert-earning',
      transferId: 'tr-1',
      providerOrgId: 'acme-hq',
      targetOrgId: 'acme-use',
      lotId: 'lot-1',
      amount: 400,
    });

    expect(rejected).toMatchObject({
      ok: false,
      error: { code: 'earnings.lot-not-mature' },
    });
    expect((await world.balances('acme-use')).usageBalance).toBe(0);
  });

  it('rejects conversion across different ultimate identities', async () => {
    const world = createWorld(defaultOrgs);
    await providerWithLot(world, 1000);
    world.setNow(convertibleAt);

    const rejected = await world.convertEarning({
      kind: 'command',
      name: 'convert-earning',
      transferId: 'tr-1',
      providerOrgId: 'acme-hq',
      targetOrgId: 'other-hq',
      lotId: 'lot-1',
      amount: 400,
    });

    expect(rejected).toMatchObject({
      ok: false,
      error: { code: 'boundary.identity-mismatch' },
    });
  });

  it('replays the same conversion idempotently', async () => {
    const world = createWorld(defaultOrgs);
    await providerWithLot(world, 1000);
    world.setNow(convertibleAt);
    const command: ConvertEarningCommand = {
      kind: 'command',
      name: 'convert-earning',
      transferId: 'tr-1',
      providerOrgId: 'acme-hq',
      targetOrgId: 'acme-use',
      lotId: 'lot-1',
      amount: 400,
    };

    await world.convertEarning(command);
    const replay = await world.convertEarning(command);

    expect(replay).toMatchObject({
      ok: true,
      value: { usageBalanceAfter: 400, earningBalance: 600 },
    });
  });

  it('blocks conversion of the portion held by an open claim', async () => {
    const world = createWorld(defaultOrgs);
    await providerWithLot(world, 1000);
    world.setNow(convertibleAt);
    await world.holdLot({
      kind: 'command',
      name: 'hold-lot-for-claim',
      claimId: 'claim-1',
      providerOrgId: 'acme-hq',
      lotId: 'lot-1',
      amount: 600,
    });

    const rejected = await world.convertEarning({
      kind: 'command',
      name: 'convert-earning',
      transferId: 'tr-1',
      providerOrgId: 'acme-hq',
      targetOrgId: 'acme-use',
      lotId: 'lot-1',
      amount: 600,
    });

    expect(rejected).toMatchObject({
      ok: false,
      error: { code: 'earnings.insufficient-convertible' },
    });
    const [lot] = await world.lots('acme-hq');
    expect(lot).toMatchObject({ heldAmount: 600, convertibleNow: 400 });
  });
});

describe('claim journeys', () => {
  it('settles an upheld claim by moving the upheld amount back to the consumer', async () => {
    const world = createWorld(defaultOrgs);
    await providerWithLot(world, 1000);
    world.setNow(convertibleAt);
    await world.holdLot({
      kind: 'command',
      name: 'hold-lot-for-claim',
      claimId: 'claim-1',
      providerOrgId: 'acme-hq',
      lotId: 'lot-1',
      amount: 600,
    });

    const settled = await world.settleClaim({
      kind: 'command',
      name: 'settle-claim-adjustment',
      adjustmentId: 'adj-1',
      providerOrgId: 'acme-hq',
      consumerOrgId: 'acme-use',
      claimId: 'claim-1',
      upheldAmount: 250,
    });

    expect(settled).toMatchObject({
      ok: true,
      value: { usageBalanceAfter: 250, earningBalance: 750 },
    });
    expect((await world.lots('acme-hq'))[0]).toMatchObject({
      heldAmount: 350,
      convertibleNow: 400,
    });
  });

  it('releases the hold when the claim is rejected', async () => {
    const world = createWorld(defaultOrgs);
    await providerWithLot(world, 1000);
    world.setNow(convertibleAt);
    await world.holdLot({
      kind: 'command',
      name: 'hold-lot-for-claim',
      claimId: 'claim-1',
      providerOrgId: 'acme-hq',
      lotId: 'lot-1',
      amount: 600,
    });

    const released = await world.releaseHold({
      kind: 'command',
      name: 'release-lot-hold',
      claimId: 'claim-1',
      providerOrgId: 'acme-hq',
    });

    expect(released).toMatchObject({ ok: true });
    const [lot] = await world.lots('acme-hq');
    expect(lot).toMatchObject({ heldAmount: 0, convertibleNow: 1000 });
  });
});

describe('boundary freeze', () => {
  it('blocks every balance command for a suspended org', async () => {
    const world = createWorld([
      {
        orgId: 'frozen',
        status: 'suspended',
        identity: 'frozen-co',
        role: 'owner',
      },
    ]);

    const toppedUp = await world.creditTopUp({
      kind: 'command',
      name: 'credit-top-up',
      eventId: 'pay-1',
      orgId: 'frozen',
      amount: 100,
    });
    expect(toppedUp).toMatchObject({
      ok: false,
      error: { code: 'boundary.org-suspended' },
    });

    const consumed = await world.debitConsumption({
      kind: 'command',
      name: 'debit-consumption',
      eventId: 'usage-1',
      orgId: 'frozen',
      amount: 100,
    });
    expect(consumed).toMatchObject({
      ok: false,
      error: { code: 'boundary.org-suspended' },
    });

    const recorded = await world.recordLot({
      kind: 'command',
      name: 'record-settlement-lot',
      eventId: 'settle-1',
      providerOrgId: 'frozen',
      lotId: 'lot-1',
      settlementDate,
      netAmount: 100,
    });
    expect(recorded).toMatchObject({
      ok: false,
      error: { code: 'boundary.org-suspended' },
    });
  });
});

describe('statements', () => {
  it('returns the org statement sorted by time with filters applied', async () => {
    const world = createWorld(defaultOrgs);
    await world.creditTopUp({
      kind: 'command',
      name: 'credit-top-up',
      eventId: 'pay-1',
      orgId: 'acme-use',
      amount: 500,
    });
    world.setNow(new Date('2026-12-12T00:00:00.000Z'));
    await world.debitConsumption({
      kind: 'command',
      name: 'debit-consumption',
      eventId: 'usage-1',
      orgId: 'acme-use',
      amount: 120,
    });

    const statement = await world.transactions('acme-use');
    expect(statement.map((entry) => entry.eventId)).toEqual([
      'pay-1',
      'usage-1',
    ]);
  });
});
