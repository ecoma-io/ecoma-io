import { describe, expect, it } from 'vitest';
import { UsageAccount } from './usage-account.ts';

const occurredAt = new Date('2026-12-11T00:00:00.000Z');

describe('UsageAccount.open', () => {
  it('starts at zero balance and version 0', () => {
    const account = UsageAccount.open('org-1');

    expect(account.id).toBe('usage-account:org-1');
    expect(account.balance).toBe(0);
    expect(account.absorbedTotal).toBe(0);
    expect(account.version).toBe(0);
  });
});

describe('UsageAccount.creditTopUp', () => {
  it('credits the balance and records a top-up event', () => {
    const account = UsageAccount.open('org-1');

    const result = account.creditTopUp('evt-1', 500, occurredAt);

    expect(result).toEqual({
      ok: true,
      value: { applied: true, balanceAfter: 500 },
    });
    expect(account.balance).toBe(500);
    const events = account.peekDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.name).toBe(
      'balance-management:domain-event:top-up-credited',
    );
    expect(events[0]?.payload).toEqual({
      orgId: 'org-1',
      amount: 500,
      balanceAfter: 500,
    });
    expect(events[0]?.eventId).toBe('evt-1');
    expect(account.version).toBe(1);
  });

  it('rejects non-positive and non-integer amounts', () => {
    const account = UsageAccount.open('org-1');

    expect(account.creditTopUp('evt-1', 0, occurredAt)).toMatchObject({
      ok: false,
      error: { code: 'usage.invalid-amount' },
    });
    expect(account.creditTopUp('evt-2', -100, occurredAt)).toMatchObject({
      ok: false,
      error: { code: 'usage.invalid-amount' },
    });
    expect(account.creditTopUp('evt-3', 1.5, occurredAt)).toMatchObject({
      ok: false,
      error: { code: 'usage.invalid-amount' },
    });
    expect(account.balance).toBe(0);
  });

  it('is idempotent on a repeated event id', () => {
    const account = UsageAccount.open('org-1');
    account.creditTopUp('evt-1', 500, occurredAt);

    const result = account.creditTopUp('evt-1', 500, occurredAt);

    expect(result).toEqual({
      ok: true,
      value: { applied: false, balanceAfter: 500 },
    });
    expect(account.balance).toBe(500);
    expect(account.version).toBe(1);
  });
});

describe('UsageAccount reward, refund and conversion credits', () => {
  it('records the matching event name for each credit kind', () => {
    const account = UsageAccount.open('org-1');
    account.creditReward('evt-r', 10, occurredAt);
    account.creditRefund('evt-f', 20, occurredAt);
    account.creditConversion('evt-c', 30, occurredAt);

    const names = account.peekDomainEvents().map((event) => event.name);
    expect(names).toEqual([
      'balance-management:domain-event:reward-credited',
      'balance-management:domain-event:refund-credited',
      'balance-management:domain-event:conversion-credited',
    ]);
    expect(account.balance).toBe(60);
  });
});

describe('UsageAccount.debitConsumption', () => {
  it('debits the balance and flags depletion at zero', () => {
    const account = UsageAccount.open('org-1');
    account.creditTopUp('evt-1', 100, occurredAt);

    const result = account.debitConsumption('evt-2', 100, occurredAt);

    expect(result).toEqual({
      ok: true,
      value: { applied: true, balanceAfter: 0 },
    });
    const payload = account.peekDomainEvents().at(-1)?.payload as Record<
      string,
      unknown
    >;
    expect(payload.depleted).toBe(true);
  });

  it('goes negative without rejection and flags depletion', () => {
    const account = UsageAccount.open('org-1');

    const result = account.debitConsumption('evt-1', 200, occurredAt);

    expect(result).toEqual({
      ok: true,
      value: { applied: true, balanceAfter: -200 },
    });
    const payload = account.peekDomainEvents().at(-1)?.payload as Record<
      string,
      unknown
    >;
    expect(payload.depleted).toBe(true);
    expect(account.balance).toBe(-200);
  });

  it('rejects invalid amounts without mutation', () => {
    const account = UsageAccount.open('org-1');

    expect(account.debitConsumption('evt-1', 0, occurredAt)).toMatchObject({
      ok: false,
      error: { code: 'usage.invalid-amount' },
    });
    expect(account.balance).toBe(0);
  });

  it('is idempotent on a repeated event id', () => {
    const account = UsageAccount.open('org-1');
    account.creditTopUp('evt-1', 100, occurredAt);
    account.debitConsumption('evt-2', 40, occurredAt);

    const result = account.debitConsumption('evt-2', 40, occurredAt);

    expect(result).toEqual({
      ok: true,
      value: { applied: false, balanceAfter: 60 },
    });
    expect(account.balance).toBe(60);
    expect(account.version).toBe(2);
  });
});

describe('UsageAccount.chargeOffDebt', () => {
  it('absorbs the negative balance into absorbedTotal', () => {
    const account = UsageAccount.open('org-1');
    account.debitConsumption('evt-1', 300, occurredAt);

    const result = account.chargeOffDebt('evt-2', occurredAt);

    expect(result).toEqual({
      ok: true,
      value: { applied: true, absorbedAmount: 300, absorbedTotal: 300 },
    });
    expect(account.balance).toBe(0);
    expect(account.version).toBe(2);
    const payload = account.peekDomainEvents().at(-1)?.payload as Record<
      string,
      unknown
    >;
    expect(payload.absorbedTotal).toBe(300);
  });

  it('rejects a charge-off when there is no debt', () => {
    const account = UsageAccount.open('org-1');
    account.creditTopUp('evt-1', 100, occurredAt);

    expect(account.chargeOffDebt('evt-2', occurredAt)).toMatchObject({
      ok: false,
      error: { code: 'usage.no-debt' },
    });
  });

  it('is idempotent on a repeated event id', () => {
    const account = UsageAccount.open('org-1');
    account.debitConsumption('evt-1', 50, occurredAt);
    account.chargeOffDebt('evt-2', occurredAt);

    const result = account.chargeOffDebt('evt-2', occurredAt);

    expect(result).toEqual({
      ok: true,
      value: { applied: false, absorbedAmount: 0, absorbedTotal: 50 },
    });
    expect(account.version).toBe(2);
  });
});

describe('UsageAccount state round trip', () => {
  it('reconstitutes state and version with dedupe memory', () => {
    const original = UsageAccount.open('org-1');
    original.creditTopUp('evt-1', 100, occurredAt);
    original.debitConsumption('evt-2', 150, occurredAt);
    original.chargeOffDebt('evt-3', occurredAt);

    const restored = UsageAccount.reconstitute(
      original.toState(),
      original.version,
    );

    expect(restored.version).toBe(3);
    expect(restored.balance).toBe(0);
    expect(restored.absorbedTotal).toBe(50);
    expect(restored.creditTopUp('evt-1', 100, occurredAt)).toEqual({
      ok: true,
      value: { applied: false, balanceAfter: 0 },
    });
  });
});
