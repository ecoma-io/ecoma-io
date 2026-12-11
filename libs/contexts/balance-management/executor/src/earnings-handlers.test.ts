import { describe, expect, it } from 'vitest';
import { domainError, err, ok } from '@workspace/business-primitives';
import { createInMemoryUnitOfWork } from '@workspace/executor-primitives';
import type {
  Clock,
  DomainEventDispatcher,
} from '@workspace/executor-primitives';
import {
  EarningsAccount,
  type EarningsAccountRepository,
  type EarningsAccountState,
} from '@workspace/balance-management-business';
import type { KycStatusPort, OrgDirectoryPort } from './ports.ts';
import type { RecordSettlementLotCommand } from './commands.ts';
import {
  createHoldLotForClaimHandler,
  createPayOutDueEarningsHandler,
  createRecordSettlementLotHandler,
  createReleaseLotHoldHandler,
  type EarningsHandlerDeps,
} from './earnings-handlers.ts';

const settledAt = '2026-12-04T00:00:00.000Z';
const conversionOpenAt = new Date('2026-12-25T00:00:00.000Z');
const payoutDueAt = new Date('2027-01-01T00:00:00.000Z');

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

interface EarningsRepoDouble extends EarningsAccountRepository {
  failNextSave(): void;
}

function earningsRepo(): EarningsRepoDouble {
  const records = new Map<
    string,
    { state: EarningsAccountState; version: number }
  >();
  let failNext = false;
  return {
    findById: async (providerOrgId) => {
      const record = records.get(providerOrgId);
      return record === undefined
        ? undefined
        : EarningsAccount.reconstitute(record.state, record.version);
    },
    save: async (account, expectedVersion) => {
      const stored = records.get(account.toState().providerOrgId);
      if (
        failNext ||
        (stored !== undefined && stored.version !== expectedVersion)
      ) {
        failNext = false;
        return err(
          domainError('conflict', 'balance.version-conflict', 'Stale version.'),
        );
      }
      records.set(account.toState().providerOrgId, {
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

function directory(statuses: Record<string, string> = {}): OrgDirectoryPort {
  return {
    statusOf: async (orgId) =>
      statuses[orgId] === 'suspended' ? 'suspended' : 'active',
    identityOf: async () => 'acme',
    roleOf: async () => 'owner',
  };
}

function kycPort(statuses: Record<string, string>): KycStatusPort {
  return {
    statusOf: async (orgId) =>
      statuses[orgId] === 'verified' ? 'verified' : 'unverified',
  };
}

function world(
  orgs: Record<string, string> = {},
  kycStatuses: Record<string, string> = { 'acme-hq': 'verified' },
) {
  let instant = conversionOpenAt.getTime();
  const clock: Clock = { now: () => new Date(instant) };
  const repo = earningsRepo();
  const unitOfWork = createInMemoryUnitOfWork();
  const dispatcher = recordingDispatcher();
  const deps: EarningsHandlerDeps = {
    earningsAccounts: repo,
    unitOfWork,
    dispatcher,
    orgDirectory: directory(orgs),
    kyc: kycPort(kycStatuses),
    clock,
  };
  return {
    deps,
    repo,
    dispatcher,
    setNow: (instant_: Date) => {
      instant = instant_.getTime();
    },
  };
}

function lot(
  overrides: Partial<RecordSettlementLotCommand> = {},
): RecordSettlementLotCommand {
  return {
    kind: 'command',
    name: 'record-settlement-lot',
    eventId: 'settle-1',
    providerOrgId: 'acme-hq',
    lotId: 'lot-1',
    settlementDate: settledAt,
    netAmount: 1000,
    ...overrides,
  };
}

describe('earnings command handlers', () => {
  it('records settlement lots into the earning balance', async () => {
    const { deps, repo } = world();

    const first = await createRecordSettlementLotHandler(deps).handle(lot());
    const second = await createRecordSettlementLotHandler(deps).handle(
      lot({ eventId: 'settle-2', lotId: 'lot-2', netAmount: 500 }),
    );

    expect(first).toMatchObject({ ok: true, value: { earningBalance: 1000 } });
    expect(second).toMatchObject({ ok: true, value: { earningBalance: 1500 } });
    expect(await repo.findById('acme-hq')).toBeDefined();
  });

  it('rejects a duplicate lot and a non-positive amount', async () => {
    const { deps } = world();
    const handler = createRecordSettlementLotHandler(deps);
    await handler.handle(lot());

    const duplicate = await handler.handle(
      lot({ eventId: 'settle-2', lotId: 'lot-1' }),
    );
    const invalid = await handler.handle(
      lot({ eventId: 'settle-3', lotId: 'lot-2', netAmount: 0 }),
    );

    expect(duplicate).toMatchObject({
      ok: false,
      error: { code: 'earnings.lot-exists' },
    });
    expect(invalid).toMatchObject({
      ok: false,
      error: { code: 'earnings.invalid-amount' },
    });
  });

  it('holds and releases claim portions on a lot', async () => {
    const { deps } = world();
    await createRecordSettlementLotHandler(deps).handle(lot());
    const hold = createHoldLotForClaimHandler(deps);
    const release = createReleaseLotHoldHandler(deps);

    const held = await hold.handle({
      kind: 'command',
      name: 'hold-lot-for-claim',
      claimId: 'claim-1',
      providerOrgId: 'acme-hq',
      lotId: 'lot-1',
      amount: 600,
    });
    const exceeding = await hold.handle({
      kind: 'command',
      name: 'hold-lot-for-claim',
      claimId: 'claim-2',
      providerOrgId: 'acme-hq',
      lotId: 'lot-1',
      amount: 500,
    });
    const released = await release.handle({
      kind: 'command',
      name: 'release-lot-hold',
      claimId: 'claim-1',
      providerOrgId: 'acme-hq',
    });
    const unknown = await release.handle({
      kind: 'command',
      name: 'release-lot-hold',
      claimId: 'claim-9',
      providerOrgId: 'acme-hq',
    });

    expect(held).toMatchObject({ ok: true });
    expect(exceeding).toMatchObject({
      ok: false,
      error: { code: 'earnings.hold-exceeds-available' },
    });
    expect(released).toMatchObject({ ok: true });
    expect(unknown).toMatchObject({
      ok: false,
      error: { code: 'earnings.hold-not-found' },
    });
  });

  it('pays out mature lots once, after the thirty-day window', async () => {
    const { deps, repo, setNow } = world();
    await createRecordSettlementLotHandler(deps).handle(lot());
    const payOut = createPayOutDueEarningsHandler(deps);

    const early = await payOut.handle({
      kind: 'command',
      name: 'pay-out-due-earnings',
      payoutBatchId: 'payout-1',
      providerOrgId: 'acme-hq',
    });
    setNow(payoutDueAt);
    const paid = await payOut.handle({
      kind: 'command',
      name: 'pay-out-due-earnings',
      payoutBatchId: 'payout-2',
      providerOrgId: 'acme-hq',
    });
    const replayed = await payOut.handle({
      kind: 'command',
      name: 'pay-out-due-earnings',
      payoutBatchId: 'payout-2',
      providerOrgId: 'acme-hq',
    });

    expect(early).toMatchObject({ ok: true, value: { entries: [] } });
    expect(paid).toMatchObject({
      ok: true,
      value: { entries: [{ lotId: 'lot-1', amount: 1000 }] },
    });
    expect(replayed).toMatchObject({ ok: true, value: { entries: [] } });
    expect((await repo.findById('acme-hq'))?.earningBalance).toBe(0);
  });

  it('blocks payout behind verified KYC and an active organization', async () => {
    const { deps, repo, setNow } = world({}, { 'acme-hq': 'unverified' });
    await createRecordSettlementLotHandler(deps).handle(lot());
    setNow(payoutDueAt);
    const payOut = createPayOutDueEarningsHandler(deps);

    const unverified = await payOut.handle({
      kind: 'command',
      name: 'pay-out-due-earnings',
      payoutBatchId: 'payout-1',
      providerOrgId: 'acme-hq',
    });
    const suspended = await createPayOutDueEarningsHandler(
      world({ 'acme-hq': 'suspended' }).deps,
    ).handle({
      kind: 'command',
      name: 'pay-out-due-earnings',
      payoutBatchId: 'payout-2',
      providerOrgId: 'acme-hq',
    });

    expect(unverified).toMatchObject({
      ok: false,
      error: { code: 'boundary.kyc-unverified' },
    });
    expect(suspended).toMatchObject({
      ok: false,
      error: { code: 'boundary.org-suspended' },
    });
    expect((await repo.findById('acme-hq'))?.lots[0]?.paidOut).toBe(false);
  });
});
