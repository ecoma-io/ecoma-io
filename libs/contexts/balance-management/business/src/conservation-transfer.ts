import {
  DomainIntegrityError,
  semanticId,
  type Result,
  ok,
} from '@workspace/business-primitives';
import type { EarningsAccount } from './earnings-account.ts';
import type { UsageAccount } from './usage-account.ts';

export const conservationTransferSemanticId = semanticId(
  'balance-management',
  'domain-service',
  'conservation-transfer',
);

export interface ConvertToUsageInput {
  readonly earningsAccount: EarningsAccount;
  readonly usageAccount: UsageAccount;
  readonly transferId: string;
  readonly lotId: string;
  readonly amount: number;
  readonly now: Date;
}

export interface ConvertToUsageOutcome {
  readonly applied: boolean;
  readonly usageBalanceAfter: number;
}

export interface SettleClaimInput {
  readonly earningsAccount: EarningsAccount;
  readonly usageAccount: UsageAccount;
  readonly adjustmentId: string;
  readonly claimId: string;
  readonly upheldAmount: number;
  readonly occurredAt: Date;
}

export interface SettleClaimOutcome {
  readonly applied: boolean;
  readonly usageBalanceAfter: number;
}

export function convertToUsage(
  input: ConvertToUsageInput,
): Result<ConvertToUsageOutcome> {
  const balanceBefore = input.usageAccount.balance;
  const converted = input.earningsAccount.convertLot({
    transferId: input.transferId,
    lotId: input.lotId,
    amount: input.amount,
    targetOrgId: input.usageAccount.orgId,
    now: input.now,
  });
  if (!converted.ok) {
    return converted;
  }
  const credited = input.usageAccount.creditConversion(
    input.transferId,
    input.amount,
    input.now,
  );
  if (!credited.ok) {
    return credited;
  }
  const applied = converted.value.applied && credited.value.applied;
  assertOneSidedApplication(converted.value.applied, credited.value.applied);
  if (applied) {
    assertConserved(
      balanceBefore,
      input.usageAccount.balance,
      input.amount,
      'conversion',
    );
  }
  return ok({ applied, usageBalanceAfter: input.usageAccount.balance });
}

export function settleClaimAdjustment(
  input: SettleClaimInput,
): Result<SettleClaimOutcome> {
  const balanceBefore = input.usageAccount.balance;
  const adjusted = input.earningsAccount.adjustLotForClaim({
    adjustmentId: input.adjustmentId,
    claimId: input.claimId,
    upheldAmount: input.upheldAmount,
    consumerOrgId: input.usageAccount.orgId,
    occurredAt: input.occurredAt,
  });
  if (!adjusted.ok) {
    return adjusted;
  }
  const credited = input.usageAccount.creditRefund(
    input.adjustmentId,
    input.upheldAmount,
    input.occurredAt,
  );
  if (!credited.ok) {
    return credited;
  }
  const applied = adjusted.value.applied && credited.value.applied;
  assertOneSidedApplication(adjusted.value.applied, credited.value.applied);
  if (applied) {
    assertConserved(
      balanceBefore,
      input.usageAccount.balance,
      input.upheldAmount,
      'claim adjustment',
    );
  }
  return ok({ applied, usageBalanceAfter: input.usageAccount.balance });
}

function assertOneSidedApplication(
  debitedApplied: boolean,
  creditedApplied: boolean,
): void {
  if (debitedApplied !== creditedApplied) {
    throw new DomainIntegrityError(
      'Atomic transfer applied to exactly one side; conservation is broken.',
    );
  }
}

function assertConserved(
  balanceBefore: number,
  balanceAfter: number,
  transferred: number,
  transferKind: string,
): void {
  if (balanceAfter - balanceBefore !== transferred) {
    throw new DomainIntegrityError(
      `Conservation probe failed on ${transferKind}: balance delta does not equal the transferred amount.`,
    );
  }
}
