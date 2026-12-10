import { describe, expect, it } from 'vitest';
import { domainEvent } from '@workspace/business-primitives';
import {
  BalanceManagementEvents,
  EarningsAccount,
  UsageAccount,
} from '@workspace/balance-management-business';
import { createTransactionLog } from './transaction-log.ts';

const occurredAt = new Date('2026-12-11T00:00:00.000Z');

function drained(aggregate: UsageAccount | EarningsAccount) {
  return aggregate.pullDomainEvents();
}

describe('createTransactionLog', () => {
  it('maps usage credits and debits to in and out entries', async () => {
    const log = createTransactionLog();
    const usage = UsageAccount.open('org-1');
    usage.creditTopUp('evt-1', 500, occurredAt);
    usage.debitConsumption('evt-2', 200, occurredAt);
    await log.dispatch(drained(usage));

    const statement = await log.byOrg('org-1');

    expect(statement).toEqual([
      {
        eventId: 'evt-1',
        name: 'balance-management:domain-event:top-up-credited',
        direction: 'in',
        amount: 500,
        occurredAt: '2026-12-11T00:00:00.000Z',
      },
      {
        eventId: 'evt-2',
        name: 'balance-management:domain-event:consumption-debited',
        direction: 'out',
        amount: 200,
        occurredAt: '2026-12-11T00:00:00.000Z',
      },
    ]);
  });

  it('maps earnings lot flows onto the provider org', async () => {
    const log = createTransactionLog();
    const earnings = EarningsAccount.open('provider-1');
    earnings.recordLot(
      {
        eventId: 'evt-lot',
        lotId: 'lot-1',
        settlementDate: '2026-12-04T00:00:00.000Z',
        netAmount: 900,
      },
      occurredAt,
    );
    earnings.holdLotPortion(
      { claimId: 'claim-1', lotId: 'lot-1', amount: 100 },
      occurredAt,
    );
    earnings.convertLot({
      transferId: 'tr-1',
      lotId: 'lot-1',
      amount: 300,
      targetOrgId: 'provider-1',
      now: new Date('2026-12-19T00:00:00.000Z'),
    });
    earnings.releaseLotHold('claim-1', occurredAt);
    earnings.payDueLots({
      payoutBatchId: 'payout-1',
      now: new Date('2027-01-10T00:00:00.000Z'),
    });
    await log.dispatch(drained(earnings));

    const statement = await log.byOrg('provider-1');

    expect(statement.map((entry) => entry.direction)).toEqual([
      'in',
      'out',
      'out',
    ]);
    expect(statement.map((entry) => entry.amount)).toEqual([900, 300, 600]);
    expect(statement.some((entry) => entry.name.endsWith('lot-held'))).toBe(
      false,
    );
  });

  it('filters the statement by direction and time window', async () => {
    const log = createTransactionLog();
    const usage = UsageAccount.open('org-1');
    usage.creditTopUp('evt-1', 100, new Date('2026-12-01T00:00:00.000Z'));
    usage.creditReward('evt-2', 50, new Date('2026-12-15T00:00:00.000Z'));
    usage.debitConsumption('evt-3', 30, new Date('2026-12-20T00:00:00.000Z'));
    await log.dispatch(drained(usage));

    const inflow = await log.byOrg('org-1', { directions: ['in'] });
    expect(inflow.map((entry) => entry.eventId)).toEqual(['evt-1', 'evt-2']);

    const midDecember = await log.byOrg('org-1', {
      from: '2026-12-10T00:00:00.000Z',
      to: '2026-12-19T23:59:59.000Z',
    });
    expect(midDecember.map((entry) => entry.eventId)).toEqual(['evt-2']);
  });

  it('ignores events without a money payload', async () => {
    const log = createTransactionLog();
    await log.dispatch([
      domainEvent({
        name: BalanceManagementEvents.lotHeld,
        eventId: 'hold:claim-1',
        occurredAt,
        aggregateId: 'earnings-account:provider-1',
        aggregateVersion: 1,
        payload: {
          providerOrgId: 'provider-1',
          claimId: 'claim-1',
          lotId: 'lot-1',
          amount: 100,
        },
      }),
    ]);

    expect(await log.byOrg('provider-1')).toEqual([]);
  });
});
