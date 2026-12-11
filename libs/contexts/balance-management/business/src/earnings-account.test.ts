import { describe, expect, it } from 'vitest';
import { EarningsAccount } from './earnings-account.ts';

const settlementDate = '2026-12-04T00:00:00.000Z';
const atSettlementPlus7 = new Date('2026-12-11T00:00:00.000Z');
const atSettlementPlus28 = new Date('2027-01-01T00:00:00.000Z');
const atSettlementPlus28MinusOneMs = new Date('2026-12-31T23:59:59.999Z');
const atConversionOpen = new Date('2026-12-25T00:00:00.000Z');

function accountWithLot(netAmount = 1000): EarningsAccount {
  const account = EarningsAccount.open('provider-1');
  const result = account.recordLot(
    {
      eventId: 'evt-lot-1',
      lotId: 'lot-1',
      settlementDate,
      netAmount,
    },
    atSettlementPlus7,
  );
  expect(result.ok).toBe(true);
  return account;
}

describe('EarningsAccount.recordLot', () => {
  it('records a settlement lot and raises the earning balance', () => {
    const account = EarningsAccount.open('provider-1');

    const result = account.recordLot(
      {
        eventId: 'evt-lot-1',
        lotId: 'lot-1',
        settlementDate,
        netAmount: 1000,
      },
      atSettlementPlus7,
    );

    expect(result).toEqual({
      ok: true,
      value: { applied: true, lotId: 'lot-1' },
    });
    expect(account.earningBalance).toBe(1000);
    expect(account.version).toBe(1);
    expect(account.peekDomainEvents()[0]?.name).toBe(
      'balance-management:domain-event:lot-recorded',
    );
  });

  it('rejects a duplicate lot id', () => {
    const account = accountWithLot();

    expect(
      account.recordLot(
        {
          eventId: 'evt-lot-2',
          lotId: 'lot-1',
          settlementDate,
          netAmount: 100,
        },
        atSettlementPlus7,
      ),
    ).toMatchObject({ ok: false, error: { code: 'earnings.lot-exists' } });
  });

  it('is idempotent on a repeated event id', () => {
    const account = accountWithLot();

    const result = account.recordLot(
      { eventId: 'evt-lot-1', lotId: 'lot-1', settlementDate, netAmount: 1000 },
      atSettlementPlus7,
    );

    expect(result).toEqual({
      ok: true,
      value: { applied: false, lotId: 'lot-1' },
    });
    expect(account.earningBalance).toBe(1000);
    expect(account.version).toBe(1);
  });

  it('rejects non-positive and non-integer amounts', () => {
    const account = EarningsAccount.open('provider-1');

    expect(
      account.recordLot(
        { eventId: 'evt-1', lotId: 'lot-1', settlementDate, netAmount: 0 },
        atSettlementPlus7,
      ),
    ).toMatchObject({ ok: false, error: { code: 'earnings.invalid-amount' } });
    expect(
      account.recordLot(
        { eventId: 'evt-2', lotId: 'lot-1', settlementDate, netAmount: 2.5 },
        atSettlementPlus7,
      ),
    ).toMatchObject({ ok: false, error: { code: 'earnings.invalid-amount' } });
  });
});

describe('EarningsAccount.holdLotPortion', () => {
  it('holds a portion of a lot and records the claim hold', () => {
    const account = accountWithLot();

    const result = account.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
      atSettlementPlus7,
    );

    expect(result).toEqual({ ok: true, value: { applied: true } });
    expect(account.holds).toEqual([
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
    ]);
    expect(account.lots[0]?.heldAmount).toBe(400);
  });

  it('caps the hold at the unconverted remainder', () => {
    const account = accountWithLot();
    account.convertLot({
      transferId: 'tr-1',
      lotId: 'lot-1',
      amount: 600,
      targetOrgId: 'provider-1',
      now: atConversionOpen,
    });

    const result = account.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 401 },
      atSettlementPlus7,
    );

    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'earnings.hold-exceeds-available',
        details: { available: 400 },
      },
    });
    expect(account.holds).toHaveLength(0);
  });

  it('is idempotent per claim id', () => {
    const account = accountWithLot();
    account.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
      atSettlementPlus7,
    );

    const result = account.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
      atSettlementPlus7,
    );

    expect(result).toEqual({ ok: true, value: { applied: false } });
    expect(account.holds).toHaveLength(1);
    expect(account.version).toBe(2);
  });

  it('rejects a hold on an unknown or already-paid lot', () => {
    const account = accountWithLot();
    account.payDueLots({ payoutBatchId: 'payout-1', now: atSettlementPlus28 });

    expect(
      account.holdLotPortion(
        { claimId: 'claim-1', lotId: 'lot-unknown', amount: 100 },
        atSettlementPlus28,
      ),
    ).toMatchObject({ ok: false, error: { code: 'earnings.lot-not-found' } });
    expect(
      account.holdLotPortion(
        { claimId: 'claim-2', lotId: 'lot-1', amount: 100 },
        atSettlementPlus28,
      ),
    ).toMatchObject({
      ok: false,
      error: { code: 'earnings.lot-already-paid' },
    });
  });

  it('replays a hold idempotently even after the lot was paid out', () => {
    const account = accountWithLot();
    account.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
      atSettlementPlus7,
    );
    account.payDueLots({ payoutBatchId: 'payout-1', now: atSettlementPlus28 });

    const replay = account.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
      atSettlementPlus28,
    );

    expect(replay).toEqual({ ok: true, value: { applied: false } });
    expect(account.holds).toHaveLength(1);
  });
});

describe('EarningsAccount.releaseLotHold', () => {
  it('releases the hold and frees the held portion', () => {
    const account = accountWithLot();
    account.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
      atSettlementPlus7,
    );

    const result = account.releaseLotHold('claim-1', atSettlementPlus7);

    expect(result).toEqual({ ok: true, value: { applied: true } });
    expect(account.holds).toHaveLength(0);
    expect(account.lots[0]?.heldAmount).toBe(0);
    expect(account.peekDomainEvents().at(-1)?.name).toBe(
      'balance-management:domain-event:lot-hold-released',
    );
  });

  it('rejects a release when no open hold exists', () => {
    const account = accountWithLot();

    expect(account.releaseLotHold('claim-x', atSettlementPlus7)).toMatchObject({
      ok: false,
      error: { code: 'earnings.hold-not-found' },
    });
  });
});

describe('EarningsAccount.convertLot', () => {
  it('refuses conversion before the lot is twenty-one days mature', () => {
    const account = accountWithLot();

    const result = account.convertLot({
      transferId: 'tr-1',
      lotId: 'lot-1',
      amount: 300,
      targetOrgId: 'provider-1',
      now: atSettlementPlus7,
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'earnings.lot-not-mature' },
    });
    expect(account.lots[0]?.convertedAmount).toBe(0);
  });

  it('converts a mature lot remainder and records the conversion', () => {
    const account = accountWithLot();

    const result = account.convertLot({
      transferId: 'tr-1',
      lotId: 'lot-1',
      amount: 300,
      targetOrgId: 'provider-1',
      now: atConversionOpen,
    });

    expect(result).toEqual({
      ok: true,
      value: { applied: true, convertedAmount: 300 },
    });
    expect(account.earningBalance).toBe(700);
    expect(account.version).toBe(2);
    expect(account.peekDomainEvents().at(-1)?.name).toBe(
      'balance-management:domain-event:earning-converted',
    );
  });

  it('excludes held portions from the convertible remainder', () => {
    const account = accountWithLot();
    account.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
      atSettlementPlus7,
    );

    const result = account.convertLot({
      transferId: 'tr-1',
      lotId: 'lot-1',
      amount: 601,
      targetOrgId: 'provider-1',
      now: atConversionOpen,
    });

    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'earnings.insufficient-convertible',
        details: { convertible: 600 },
      },
    });
  });

  it('is idempotent on a repeated transfer id', () => {
    const account = accountWithLot();
    account.convertLot({
      transferId: 'tr-1',
      lotId: 'lot-1',
      amount: 300,
      targetOrgId: 'provider-1',
      now: atConversionOpen,
    });

    const result = account.convertLot({
      transferId: 'tr-1',
      lotId: 'lot-1',
      amount: 300,
      targetOrgId: 'provider-1',
      now: atSettlementPlus7,
    });

    expect(result).toEqual({
      ok: true,
      value: { applied: false, convertedAmount: 300 },
    });
    expect(account.earningBalance).toBe(700);
    expect(account.version).toBe(2);
  });

  it('refuses a conversion on an unknown or paid lot', () => {
    const account = accountWithLot();
    account.payDueLots({ payoutBatchId: 'payout-1', now: atSettlementPlus28 });

    expect(
      account.convertLot({
        transferId: 'tr-x',
        lotId: 'lot-unknown',
        amount: 100,
        targetOrgId: 'provider-1',
        now: atSettlementPlus28,
      }),
    ).toMatchObject({ ok: false, error: { code: 'earnings.lot-not-found' } });
    expect(
      account.convertLot({
        transferId: 'tr-y',
        lotId: 'lot-1',
        amount: 100,
        targetOrgId: 'provider-1',
        now: atSettlementPlus28,
      }),
    ).toMatchObject({
      ok: false,
      error: { code: 'earnings.lot-already-paid' },
    });
  });

  it('replays a conversion idempotently even after the lot was paid out', () => {
    const account = accountWithLot();
    account.convertLot({
      transferId: 'tr-1',
      lotId: 'lot-1',
      amount: 400,
      targetOrgId: 'provider-1',
      now: atConversionOpen,
    });
    account.payDueLots({ payoutBatchId: 'payout-1', now: atSettlementPlus28 });

    const replay = account.convertLot({
      transferId: 'tr-1',
      lotId: 'lot-1',
      amount: 400,
      targetOrgId: 'provider-1',
      now: atSettlementPlus28,
    });

    expect(replay).toEqual({
      ok: true,
      value: { applied: false, convertedAmount: 400 },
    });
  });
});

describe('EarningsAccount.adjustLotForClaim', () => {
  it('removes the upheld amount from the lot and the hold', () => {
    const account = accountWithLot();
    account.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
      atSettlementPlus7,
    );

    const result = account.adjustLotForClaim({
      adjustmentId: 'adj-1',
      claimId: 'claim-1',
      upheldAmount: 250,
      consumerOrgId: 'consumer-1',
      occurredAt: atSettlementPlus7,
    });

    expect(result).toEqual({ ok: true, value: { applied: true } });
    expect(account.lots[0]).toEqual({
      lotId: 'lot-1',
      settlementDate,
      amount: 750,
      convertedAmount: 0,
      heldAmount: 150,
      paidOut: false,
    });
    expect(account.holds).toEqual([
      { claimId: 'claim-1', lotId: 'lot-1', amount: 150 },
    ]);
    expect(account.peekDomainEvents().at(-1)?.name).toBe(
      'balance-management:domain-event:lot-adjusted',
    );
  });

  it('drops the hold once fully consumed', () => {
    const account = accountWithLot();
    account.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
      atSettlementPlus7,
    );

    account.adjustLotForClaim({
      adjustmentId: 'adj-1',
      claimId: 'claim-1',
      upheldAmount: 400,
      consumerOrgId: 'consumer-1',
      occurredAt: atSettlementPlus7,
    });

    expect(account.holds).toHaveLength(0);
    expect(account.lots[0]?.heldAmount).toBe(0);
    expect(account.earningBalance).toBe(600);
  });

  it('rejects an adjustment above the held amount', () => {
    const account = accountWithLot();
    account.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
      atSettlementPlus7,
    );

    expect(
      account.adjustLotForClaim({
        adjustmentId: 'adj-1',
        claimId: 'claim-1',
        upheldAmount: 401,
        consumerOrgId: 'consumer-1',
        occurredAt: atSettlementPlus7,
      }),
    ).toMatchObject({
      ok: false,
      error: { code: 'earnings.adjustment-exceeds-hold' },
    });
  });

  it('rejects an adjustment when the claim hold is missing', () => {
    const account = accountWithLot();

    expect(
      account.adjustLotForClaim({
        adjustmentId: 'adj-1',
        claimId: 'claim-x',
        upheldAmount: 100,
        consumerOrgId: 'consumer-1',
        occurredAt: atSettlementPlus7,
      }),
    ).toMatchObject({ ok: false, error: { code: 'earnings.hold-not-found' } });
  });

  it('is idempotent on a repeated adjustment id', () => {
    const account = accountWithLot();
    account.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
      atSettlementPlus7,
    );
    account.adjustLotForClaim({
      adjustmentId: 'adj-1',
      claimId: 'claim-1',
      upheldAmount: 250,
      consumerOrgId: 'consumer-1',
      occurredAt: atSettlementPlus7,
    });

    const result = account.adjustLotForClaim({
      adjustmentId: 'adj-1',
      claimId: 'claim-1',
      upheldAmount: 250,
      consumerOrgId: 'consumer-1',
      occurredAt: atSettlementPlus7,
    });

    expect(result).toEqual({ ok: true, value: { applied: false } });
    expect(account.earningBalance).toBe(750);
    expect(account.version).toBe(3);
  });

  it('rejects an adjustment on an already-paid lot', () => {
    const state = {
      providerOrgId: 'provider-1',
      lots: [
        {
          lotId: 'lot-1',
          settlementDate,
          amount: 600,
          convertedAmount: 0,
          heldAmount: 400,
          paidOut: true,
        },
      ],
      holds: [{ claimId: 'claim-1', lotId: 'lot-1', amount: 400 }],
      paidOutTotal: 600,
      appliedEventIds: [],
    };
    const account = EarningsAccount.reconstitute(state, 5);

    const result = account.adjustLotForClaim({
      adjustmentId: 'adj-1',
      claimId: 'claim-1',
      upheldAmount: 250,
      consumerOrgId: 'consumer-1',
      occurredAt: atConversionOpen,
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'earnings.lot-already-paid' },
    });
  });
});

describe('EarningsAccount.payDueLots', () => {
  it('pays all mature lots in one event and marks them paid', () => {
    const account = accountWithLot(1000);
    const second = account.recordLot(
      {
        eventId: 'evt-lot-2',
        lotId: 'lot-2',
        settlementDate: '2026-12-09T00:00:00.000Z',
        netAmount: 500,
      },
      atSettlementPlus7,
    );
    expect(second.ok).toBe(true);

    const result = account.payDueLots({
      payoutBatchId: 'payout-1',
      now: new Date('2027-01-08T00:00:00.000Z'),
    });

    expect(result).toEqual({
      ok: true,
      value: {
        applied: true,
        entries: [
          { lotId: 'lot-1', amount: 1000 },
          { lotId: 'lot-2', amount: 500 },
        ],
      },
    });
    expect(account.paidOutTotal).toBe(1500);
    expect(account.earningBalance).toBe(0);
    expect(account.payableBalance(atSettlementPlus28)).toBe(0);
    expect(account.version).toBe(3);
    expect(account.peekDomainEvents().at(-1)?.name).toBe(
      'balance-management:domain-event:lot-paid-out',
    );
  });

  it('leaves immature lots unpaid and reports nothing to pay', () => {
    const account = accountWithLot(1000);

    const result = account.payDueLots({
      payoutBatchId: 'payout-1',
      now: atSettlementPlus7,
    });

    expect(result).toEqual({
      ok: true,
      value: { applied: false, entries: [] },
    });
    expect(account.earningBalance).toBe(1000);
    expect(account.payableBalance(atSettlementPlus7)).toBe(0);
    expect(account.payableBalance(atSettlementPlus28MinusOneMs)).toBe(0);
    expect(account.payableBalance(atSettlementPlus28)).toBe(1000);
  });

  it('leaves contested lots for a later payout batch', () => {
    const account = accountWithLot(1000);
    account.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
      atSettlementPlus7,
    );

    const first = account.payDueLots({
      payoutBatchId: 'payout-1',
      now: atSettlementPlus28,
    });
    expect(first).toEqual({ ok: true, value: { applied: false, entries: [] } });
    expect(account.earningBalance).toBe(1000);

    const released = account.releaseLotHold('claim-1', atSettlementPlus28);
    expect(released).toEqual({ ok: true, value: { applied: true } });

    const second = account.payDueLots({
      payoutBatchId: 'payout-2',
      now: atSettlementPlus28,
    });
    expect(second).toEqual({
      ok: true,
      value: { applied: true, entries: [{ lotId: 'lot-1', amount: 1000 }] },
    });
  });

  it('pays only the unconverted remainder of a partially converted lot', () => {
    const account = accountWithLot(1000);
    account.convertLot({
      transferId: 'tr-1',
      lotId: 'lot-1',
      amount: 600,
      targetOrgId: 'provider-1',
      now: atConversionOpen,
    });

    const result = account.payDueLots({
      payoutBatchId: 'payout-1',
      now: atSettlementPlus28,
    });

    expect(result).toEqual({
      ok: true,
      value: { applied: true, entries: [{ lotId: 'lot-1', amount: 400 }] },
    });
    expect(account.paidOutTotal).toBe(400);
  });

  it('is idempotent on a repeated payout batch id', () => {
    const account = accountWithLot(1000);
    account.payDueLots({ payoutBatchId: 'payout-1', now: atSettlementPlus28 });

    const result = account.payDueLots({
      payoutBatchId: 'payout-1',
      now: atSettlementPlus28,
    });

    expect(result).toEqual({
      ok: true,
      value: { applied: false, entries: [] },
    });
    expect(account.paidOutTotal).toBe(1000);
    expect(account.version).toBe(2);
  });
});

describe('EarningsAccount state round trip', () => {
  it('reconstitutes lots, holds and dedupe memory', () => {
    const original = accountWithLot(1000);
    original.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 400 },
      atSettlementPlus7,
    );
    original.convertLot({
      transferId: 'tr-1',
      lotId: 'lot-1',
      amount: 200,
      targetOrgId: 'provider-1',
      now: atConversionOpen,
    });

    const restored = EarningsAccount.reconstitute(
      original.toState(),
      original.version,
    );

    expect(restored.earningBalance).toBe(800);
    expect(restored.holds).toHaveLength(1);
    expect(
      restored.recordLot(
        {
          eventId: 'evt-lot-1',
          lotId: 'lot-1',
          settlementDate,
          netAmount: 1000,
        },
        atSettlementPlus7,
      ),
    ).toEqual({ ok: true, value: { applied: false, lotId: 'lot-1' } });
  });
});
