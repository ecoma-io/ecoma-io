import {
  err,
  ok,
  semanticId,
  type Result,
} from '@workspace/business-primitives';
import type {
  Clock,
  CommandHandler,
  DomainEventDispatcher,
  UnitOfWork,
} from '@workspace/executor-primitives';
import {
  EarningsAccount,
  type EarningsAccountRepository,
  type PaidLotEntry,
} from '@workspace/balance-management-business';
import {
  assertKycVerified,
  assertOrgsActive,
  type KycStatusPort,
  type OrgDirectoryPort,
} from './ports.ts';
import type {
  HoldLotForClaimCommand,
  PayOutDueEarningsCommand,
  RecordSettlementLotCommand,
  ReleaseLotHoldCommand,
} from './commands.ts';
import { transact } from './transaction.ts';

export const uc04RecordSettlementLotSemanticId = semanticId(
  'balance-management',
  'use-case',
  'uc04-record-settlement-lot',
);
export const uc05HoldLotForClaimSemanticId = semanticId(
  'balance-management',
  'use-case',
  'uc05-hold-lot-for-claim',
);
export const uc06ReleaseLotHoldSemanticId = semanticId(
  'balance-management',
  'use-case',
  'uc06-release-lot-hold',
);
export const uc08PayOutDueEarningsSemanticId = semanticId(
  'balance-management',
  'use-case',
  'uc08-pay-out-due-earnings',
);

export interface EarningBalanceResult {
  readonly earningBalance: number;
}

export interface PayoutResult {
  readonly entries: readonly PaidLotEntry[];
}

export interface EarningsHandlerDeps {
  readonly earningsAccounts: EarningsAccountRepository;
  readonly unitOfWork: UnitOfWork;
  readonly dispatcher: DomainEventDispatcher;
  readonly orgDirectory: OrgDirectoryPort;
  readonly kyc: KycStatusPort;
  readonly clock: Clock;
}

interface EarningsMutation<R> {
  readonly outcome: Result<R>;
  readonly account: EarningsAccount;
}

async function applyEarningsMutation<R>(
  deps: EarningsHandlerDeps,
  providerOrgId: string,
  mutate: (account: EarningsAccount, occurredAt: Date) => Result<R>,
): Promise<EarningsMutation<R>> {
  let loaded: EarningsAccount | undefined;
  const outcome = await transact(deps.unitOfWork, deps.dispatcher, async () => {
    const account =
      (await deps.earningsAccounts.findById(providerOrgId)) ??
      EarningsAccount.open(providerOrgId);
    loaded = account;
    const expectedVersion = account.version;
    const step = mutate(account, deps.clock.now());
    if (!step.ok) {
      return { outcome: step, touched: [] };
    }
    const saved = await deps.earningsAccounts.save(account, expectedVersion);
    if (!saved.ok) {
      return { outcome: saved, touched: [] };
    }
    return { outcome: step, touched: [account] };
  });
  return { outcome, account: loaded ?? EarningsAccount.open(providerOrgId) };
}

export function createRecordSettlementLotHandler(
  deps: EarningsHandlerDeps,
): CommandHandler<RecordSettlementLotCommand, EarningBalanceResult> {
  return {
    handle: async (command) => {
      const gate = await assertOrgsActive(deps.orgDirectory, [
        command.providerOrgId,
      ]);
      if (gate !== undefined) {
        return err(gate);
      }
      const { outcome, account } = await applyEarningsMutation(
        deps,
        command.providerOrgId,
        (target, occurredAt) =>
          target.recordLot(
            {
              eventId: command.eventId,
              lotId: command.lotId,
              settlementDate: command.settlementDate,
              netAmount: command.netAmount,
            },
            occurredAt,
          ),
      );
      if (!outcome.ok) {
        return outcome;
      }
      return ok({ earningBalance: account.earningBalance });
    },
  };
}

export function createHoldLotForClaimHandler(
  deps: EarningsHandlerDeps,
): CommandHandler<HoldLotForClaimCommand, void> {
  return {
    handle: async (command) => {
      const gate = await assertOrgsActive(deps.orgDirectory, [
        command.providerOrgId,
      ]);
      if (gate !== undefined) {
        return err(gate);
      }
      const { outcome } = await applyEarningsMutation(
        deps,
        command.providerOrgId,
        (target, occurredAt) =>
          target.holdLotPortion(
            {
              claimId: command.claimId,
              lotId: command.lotId,
              amount: command.amount,
            },
            occurredAt,
          ),
      );
      if (!outcome.ok) {
        return outcome;
      }
      return ok(undefined);
    },
  };
}

export function createReleaseLotHoldHandler(
  deps: EarningsHandlerDeps,
): CommandHandler<ReleaseLotHoldCommand, void> {
  return {
    handle: async (command) => {
      const gate = await assertOrgsActive(deps.orgDirectory, [
        command.providerOrgId,
      ]);
      if (gate !== undefined) {
        return err(gate);
      }
      const { outcome } = await applyEarningsMutation(
        deps,
        command.providerOrgId,
        (target, occurredAt) =>
          target.releaseLotHold(command.claimId, occurredAt),
      );
      if (!outcome.ok) {
        return outcome;
      }
      return ok(undefined);
    },
  };
}

export function createPayOutDueEarningsHandler(
  deps: EarningsHandlerDeps,
): CommandHandler<PayOutDueEarningsCommand, PayoutResult> {
  return {
    handle: async (command) => {
      const gate = await assertOrgsActive(deps.orgDirectory, [
        command.providerOrgId,
      ]);
      if (gate !== undefined) {
        return err(gate);
      }
      const kycGate = await assertKycVerified(deps.kyc, command.providerOrgId);
      if (kycGate !== undefined) {
        return err(kycGate);
      }
      const { outcome } = await applyEarningsMutation(
        deps,
        command.providerOrgId,
        (target) =>
          target.payDueLots({
            payoutBatchId: command.payoutBatchId,
            now: deps.clock.now(),
          }),
      );
      if (!outcome.ok) {
        return outcome;
      }
      return ok({ entries: outcome.value.entries });
    },
  };
}
