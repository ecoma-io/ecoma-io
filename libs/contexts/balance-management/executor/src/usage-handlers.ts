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
  UsageAccount,
  type UsageAccountRepository,
} from '@workspace/balance-management-business';
import { assertOrgsActive, type OrgDirectoryPort } from './ports.ts';
import type {
  ChargeOffDebtCommand,
  CreditRefundCommand,
  CreditRewardCommand,
  CreditTopUpCommand,
  DebitConsumptionCommand,
} from './commands.ts';
import { transact } from './transaction.ts';

export const uc01TopUpSemanticId = semanticId(
  'balance-management',
  'use-case',
  'uc01-top-up',
);
export const uc02CreditRewardSemanticId = semanticId(
  'balance-management',
  'use-case',
  'uc02-credit-reward',
);
export const uc03CreditRefundSemanticId = semanticId(
  'balance-management',
  'use-case',
  'uc03-credit-refund',
);
export const uc10ChargeConsumptionSemanticId = semanticId(
  'balance-management',
  'use-case',
  'uc10-charge-consumption',
);
export const uc09ChargeOffDebtSemanticId = semanticId(
  'balance-management',
  'use-case',
  'uc09-charge-off-debt',
);

export interface BalanceAfterResult {
  readonly balanceAfter: number;
}

export interface ChargeOffResult {
  readonly absorbedAmount: number;
}

export interface UsageHandlerDeps {
  readonly usageAccounts: UsageAccountRepository;
  readonly unitOfWork: UnitOfWork;
  readonly dispatcher: DomainEventDispatcher;
  readonly orgDirectory: OrgDirectoryPort;
  readonly clock: Clock;
}

async function applyUsageMutation<R>(
  deps: UsageHandlerDeps,
  orgId: string,
  eventId: string,
  mutate: (account: UsageAccount, occurredAt: Date) => Result<R>,
): Promise<Result<R>> {
  return transact(deps.unitOfWork, deps.dispatcher, async () => {
    const account =
      (await deps.usageAccounts.findById(orgId)) ?? UsageAccount.open(orgId);
    const expectedVersion = account.version;
    const outcome = mutate(account, deps.clock.now());
    if (!outcome.ok) {
      return { outcome, touched: [] };
    }
    const saved = await deps.usageAccounts.save(account, expectedVersion);
    if (!saved.ok) {
      return { outcome: saved, touched: [] };
    }
    return { outcome, touched: [account] };
  });
}

export function createCreditTopUpHandler(
  deps: UsageHandlerDeps,
): CommandHandler<CreditTopUpCommand, BalanceAfterResult> {
  return {
    handle: async (command) => {
      const gate = await assertOrgsActive(deps.orgDirectory, [command.orgId]);
      if (gate !== undefined) {
        return err(gate);
      }
      return applyUsageMutation(
        deps,
        command.orgId,
        command.eventId,
        (account, occurredAt) =>
          account.creditTopUp(command.eventId, command.amount, occurredAt),
      );
    },
  };
}

export function createCreditRewardHandler(
  deps: UsageHandlerDeps,
): CommandHandler<CreditRewardCommand, BalanceAfterResult> {
  return {
    handle: async (command) => {
      const gate = await assertOrgsActive(deps.orgDirectory, [command.orgId]);
      if (gate !== undefined) {
        return err(gate);
      }
      return applyUsageMutation(
        deps,
        command.orgId,
        command.eventId,
        (account, occurredAt) =>
          account.creditReward(command.eventId, command.amount, occurredAt),
      );
    },
  };
}

export function createCreditRefundHandler(
  deps: UsageHandlerDeps,
): CommandHandler<CreditRefundCommand, BalanceAfterResult> {
  return {
    handle: async (command) => {
      const gate = await assertOrgsActive(deps.orgDirectory, [command.orgId]);
      if (gate !== undefined) {
        return err(gate);
      }
      return applyUsageMutation(
        deps,
        command.orgId,
        command.eventId,
        (account, occurredAt) =>
          account.creditRefund(command.eventId, command.amount, occurredAt),
      );
    },
  };
}

export function createDebitConsumptionHandler(
  deps: UsageHandlerDeps,
): CommandHandler<DebitConsumptionCommand, BalanceAfterResult> {
  return {
    handle: async (command) => {
      const gate = await assertOrgsActive(deps.orgDirectory, [command.orgId]);
      if (gate !== undefined) {
        return err(gate);
      }
      return applyUsageMutation(
        deps,
        command.orgId,
        command.eventId,
        (account, occurredAt) =>
          account.debitConsumption(command.eventId, command.amount, occurredAt),
      );
    },
  };
}

export function createChargeOffDebtHandler(
  deps: UsageHandlerDeps,
): CommandHandler<ChargeOffDebtCommand, ChargeOffResult> {
  return {
    handle: async (command) => {
      const gate = await assertOrgsActive(deps.orgDirectory, [command.orgId]);
      if (gate !== undefined) {
        return err(gate);
      }
      return applyUsageMutation(
        deps,
        command.orgId,
        command.eventId,
        (account, occurredAt) =>
          applyChargeOff(account, command.eventId, occurredAt),
      );
    },
  };
}

function applyChargeOff(
  account: UsageAccount,
  eventId: string,
  occurredAt: Date,
): Result<ChargeOffResult> {
  const outcome = account.chargeOffDebt(eventId, occurredAt);
  if (!outcome.ok) {
    return outcome;
  }
  return ok({ absorbedAmount: outcome.value.absorbedAmount });
}
