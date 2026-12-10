import { describe, expect, it } from 'vitest';
import { DomainIntegrityError } from '@workspace/business-primitives';
import {
  convertToUsage,
  settleClaimAdjustment,
} from './conservation-transfer.ts';
import { EarningsAccount } from './earnings-account.ts';
import { UsageAccount } from './usage-account.ts';

const settlementDate = '2026-12-04T00:00:00.000Z';
const now = new Date('2026-12-19T00:00:00.000Z');

function providerAccount(): EarningsAccount {
  const earnings = EarningsAccount.open('provider-1');
  const recorded = earnings.recordLot(
    {
      eventId: 'evt-lot-1',
      lotId: 'lot-1',
      settlementDate,
      netAmount: 1000,
    },
    now,
  );
  expect(recorded.ok).toBe(true);
  return earnings;
}

describe('convertToUsage', () => {
  it('moves the amount from the lot into the usage balance in one step', () => {
    const earnings = providerAccount();
    const usage = UsageAccount.open('provider-1');

    const result = convertToUsage({
      earningsAccount: earnings,
      usageAccount: usage,
      transferId: 'tr-1',
      lotId: 'lot-1',
      amount: 300,
      now,
    });

    expect(result).toEqual({
      ok: true,
      value: { applied: true, usageBalanceAfter: 300 },
    });
    expect(usage.balance).toBe(300);
    expect(earnings.earningBalance).toBe(700);
    const transferEvents = [
      ...(earnings.peekDomainEvents().at(-1)?.name ===
      'balance-management:domain-event:earning-converted'
        ? [earnings.peekDomainEvents().at(-1)]
        : []),
      usage.peekDomainEvents().at(-1),
    ];
    expect(transferEvents).toEqual([
      expect.objectContaining({ eventId: 'tr-1' }),
      expect.objectContaining({ eventId: 'tr-1' }),
    ]);
  });

  it('replays idempotently without changing either side', () => {
    const earnings = providerAccount();
    const usage = UsageAccount.open('provider-1');
    convertToUsage({
      earningsAccount: earnings,
      usageAccount: usage,
      transferId: 'tr-1',
      lotId: 'lot-1',
      amount: 300,
      now,
    });

    const result = convertToUsage({
      earningsAccount: earnings,
      usageAccount: usage,
      transferId: 'tr-1',
      lotId: 'lot-1',
      amount: 300,
      now,
    });

    expect(result).toEqual({
      ok: true,
      value: { applied: false, usageBalanceAfter: 300 },
    });
    expect(usage.balance).toBe(300);
    expect(earnings.earningBalance).toBe(700);
  });

  it('fails on an immature lot and leaves the usage balance untouched', () => {
    const earnings = providerAccount();
    const usage = UsageAccount.open('provider-1');

    const result = convertToUsage({
      earningsAccount: earnings,
      usageAccount: usage,
      transferId: 'tr-1',
      lotId: 'lot-1',
      amount: 300,
      now: new Date('2026-12-10T00:00:00.000Z'),
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'earnings.lot-not-mature' },
    });
    expect(usage.balance).toBe(0);
    expect(usage.peekDomainEvents()).toHaveLength(0);
  });

  it('throws an integrity error when exactly one side already applied', () => {
    const earnings = providerAccount();
    earnings.convertLot({
      transferId: 'tr-1',
      lotId: 'lot-1',
      amount: 300,
      targetOrgId: 'provider-1',
      now,
    });
    const usage = UsageAccount.open('provider-1');

    expect(() =>
      convertToUsage({
        earningsAccount: earnings,
        usageAccount: usage,
        transferId: 'tr-1',
        lotId: 'lot-1',
        amount: 300,
        now,
      }),
    ).toThrow(DomainIntegrityError);
  });
});

describe('settleClaimAdjustment', () => {
  it('moves the upheld amount from the provider lot to the consumer balance', () => {
    const earnings = providerAccount();
    earnings.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
      now,
    );
    const usage = UsageAccount.open('consumer-1');

    const result = settleClaimAdjustment({
      earningsAccount: earnings,
      usageAccount: usage,
      adjustmentId: 'adj-1',
      claimId: 'claim-1',
      upheldAmount: 250,
      occurredAt: now,
    });

    expect(result).toEqual({
      ok: true,
      value: { applied: true, usageBalanceAfter: 250 },
    });
    expect(usage.balance).toBe(250);
    expect(earnings.earningBalance).toBe(750);
    expect(earnings.holds).toEqual([
      { claimId: 'claim-1', lotId: 'lot-1', amount: 150 },
    ]);
    expect(usage.peekDomainEvents().at(-1)?.name).toBe(
      'balance-management:domain-event:refund-credited',
    );
  });

  it('fails when the claim hold is missing', () => {
    const earnings = providerAccount();
    const usage = UsageAccount.open('consumer-1');

    const result = settleClaimAdjustment({
      earningsAccount: earnings,
      usageAccount: usage,
      adjustmentId: 'adj-1',
      claimId: 'claim-x',
      upheldAmount: 250,
      occurredAt: now,
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'earnings.hold-not-found' },
    });
    expect(usage.balance).toBe(0);
    expect(earnings.earningBalance).toBe(1000);
  });

  it('fails when the upheld amount exceeds the hold', () => {
    const earnings = providerAccount();
    earnings.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
      now,
    );
    const usage = UsageAccount.open('consumer-1');

    const result = settleClaimAdjustment({
      earningsAccount: earnings,
      usageAccount: usage,
      adjustmentId: 'adj-1',
      claimId: 'claim-1',
      upheldAmount: 500,
      occurredAt: now,
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'earnings.adjustment-exceeds-hold' },
    });
    expect(usage.balance).toBe(0);
    expect(earnings.holds).toEqual([
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
    ]);
  });

  it('replays idempotently without changing either side', () => {
    const earnings = providerAccount();
    earnings.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
      now,
    );
    const usage = UsageAccount.open('consumer-1');
    settleClaimAdjustment({
      earningsAccount: earnings,
      usageAccount: usage,
      adjustmentId: 'adj-1',
      claimId: 'claim-1',
      upheldAmount: 250,
      occurredAt: now,
    });

    const result = settleClaimAdjustment({
      earningsAccount: earnings,
      usageAccount: usage,
      adjustmentId: 'adj-1',
      claimId: 'claim-1',
      upheldAmount: 250,
      occurredAt: now,
    });

    expect(result).toEqual({
      ok: true,
      value: { applied: false, usageBalanceAfter: 250 },
    });
    expect(usage.balance).toBe(250);
    expect(earnings.earningBalance).toBe(750);
    expect(usage.peekDomainEvents()).toHaveLength(1);
    expect(earnings.version).toBe(3);
  });
});
