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
  UsageAccount,
  convertToUsage,
  settleClaimAdjustment,
  type EarningsAccountRepository,
  type UsageAccountRepository,
} from '@workspace/balance-management-business';
import {
  assertOrgsActive,
  assertSameIdentityOwnerConversion,
  type OrgDirectoryPort,
} from './ports.ts';
import type {
  ConvertEarningCommand,
  SettleClaimAdjustmentCommand,
} from './commands.ts';
import { transact } from './transaction.ts';

export const uc11ConvertEarningSemanticId = semanticId(
  'balance-management',
  'use-case',
  'uc11-convert-earning',
);
export const uc07SettleClaimAdjustmentSemanticId = semanticId(
  'balance-management',
  'use-case',
  'uc07-settle-claim-adjustment',
);

export interface TransferResult {
  readonly usageBalanceAfter: number;
  readonly earningBalance: number;
}

export interface TransferHandlerDeps {
  readonly usageAccounts: UsageAccountRepository;
  readonly earningsAccounts: EarningsAccountRepository;
  readonly unitOfWork: UnitOfWork;
  readonly dispatcher: DomainEventDispatcher;
  readonly orgDirectory: OrgDirectoryPort;
  readonly clock: Clock;
}

interface TwoRoots {
  readonly earnings: EarningsAccount;
  readonly usage: UsageAccount;
}

async function commitTransfer(
  deps: TransferHandlerDeps,
  providerOrgId: string,
  consumerOrgId: string,
  run: (roots: TwoRoots, now: Date) => Result<{ usageBalanceAfter: number }>,
): Promise<Result<TransferResult>> {
  return transact(deps.unitOfWork, deps.dispatcher, async () => {
    const earnings =
      (await deps.earningsAccounts.findById(providerOrgId)) ??
      EarningsAccount.open(providerOrgId);
    const usage =
      (await deps.usageAccounts.findById(consumerOrgId)) ??
      UsageAccount.open(consumerOrgId);
    const expectedEarningsVersion = earnings.version;
    const expectedUsageVersion = usage.version;
    const outcome = run({ earnings, usage }, deps.clock.now());
    if (!outcome.ok) {
      return { outcome, touched: [] };
    }
    const savedEarnings = await deps.earningsAccounts.save(
      earnings,
      expectedEarningsVersion,
    );
    if (!savedEarnings.ok) {
      return { outcome: savedEarnings, touched: [] };
    }
    const savedUsage = await deps.usageAccounts.save(
      usage,
      expectedUsageVersion,
    );
    if (!savedUsage.ok) {
      return { outcome: savedUsage, touched: [] };
    }
    return {
      outcome: ok({
        usageBalanceAfter: outcome.value.usageBalanceAfter,
        earningBalance: earnings.earningBalance,
      }),
      touched: [earnings, usage],
    };
  });
}

export function createConvertEarningHandler(
  deps: TransferHandlerDeps,
): CommandHandler<ConvertEarningCommand, TransferResult> {
  return {
    handle: async (command) => {
      const gate = await assertOrgsActive(deps.orgDirectory, [
        command.providerOrgId,
        command.targetOrgId,
      ]);
      if (gate !== undefined) {
        return err(gate);
      }
      const identityGate = await assertSameIdentityOwnerConversion(
        deps.orgDirectory,
        command.providerOrgId,
        command.targetOrgId,
      );
      if (identityGate !== undefined) {
        return err(identityGate);
      }
      return commitTransfer(
        deps,
        command.providerOrgId,
        command.targetOrgId,
        ({ earnings, usage }, now) =>
          convertToUsage({
            earningsAccount: earnings,
            usageAccount: usage,
            transferId: command.transferId,
            lotId: command.lotId,
            amount: command.amount,
            now,
          }),
      );
    },
  };
}

export function createSettleClaimAdjustmentHandler(
  deps: TransferHandlerDeps,
): CommandHandler<SettleClaimAdjustmentCommand, TransferResult> {
  return {
    handle: async (command) => {
      const gate = await assertOrgsActive(deps.orgDirectory, [
        command.providerOrgId,
        command.consumerOrgId,
      ]);
      if (gate !== undefined) {
        return err(gate);
      }
      return commitTransfer(
        deps,
        command.providerOrgId,
        command.consumerOrgId,
        ({ earnings, usage }, now) =>
          settleClaimAdjustment({
            earningsAccount: earnings,
            usageAccount: usage,
            adjustmentId: command.adjustmentId,
            claimId: command.claimId,
            upheldAmount: command.upheldAmount,
            occurredAt: now,
          }),
      );
    },
  };
}
