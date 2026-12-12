import { semanticId } from '@workspace/business-primitives';
import type { Command } from '@workspace/executor-primitives';

export const creditTopUpSemanticId = semanticId(
  'balance-management',
  'command',
  'credit-top-up',
);
export const creditRewardSemanticId = semanticId(
  'balance-management',
  'command',
  'credit-reward',
);
export const creditRefundSemanticId = semanticId(
  'balance-management',
  'command',
  'credit-refund',
);
export const debitConsumptionSemanticId = semanticId(
  'balance-management',
  'command',
  'debit-consumption',
);
export const chargeOffDebtSemanticId = semanticId(
  'balance-management',
  'command',
  'charge-off-debt',
);
export const recordSettlementLotSemanticId = semanticId(
  'balance-management',
  'command',
  'record-settlement-lot',
);
export const holdLotForClaimSemanticId = semanticId(
  'balance-management',
  'command',
  'hold-lot-for-claim',
);
export const releaseLotHoldSemanticId = semanticId(
  'balance-management',
  'command',
  'release-lot-hold',
);
export const convertEarningSemanticId = semanticId(
  'balance-management',
  'command',
  'convert-earning',
);
export const settleClaimAdjustmentSemanticId = semanticId(
  'balance-management',
  'command',
  'settle-claim-adjustment',
);
export const payOutDueEarningsSemanticId = semanticId(
  'balance-management',
  'command',
  'pay-out-due-earnings',
);

export interface CreditTopUpCommand extends Command {
  readonly name: 'credit-top-up';
  readonly eventId: string;
  readonly orgId: string;
  readonly amount: number;
}

export interface CreditRewardCommand extends Command {
  readonly name: 'credit-reward';
  readonly eventId: string;
  readonly orgId: string;
  readonly amount: number;
}

export interface CreditRefundCommand extends Command {
  readonly name: 'credit-refund';
  readonly eventId: string;
  readonly orgId: string;
  readonly amount: number;
}

export interface DebitConsumptionCommand extends Command {
  readonly name: 'debit-consumption';
  readonly eventId: string;
  readonly orgId: string;
  readonly amount: number;
}

export interface ChargeOffDebtCommand extends Command {
  readonly name: 'charge-off-debt';
  readonly eventId: string;
  readonly orgId: string;
}

export interface RecordSettlementLotCommand extends Command {
  readonly name: 'record-settlement-lot';
  readonly eventId: string;
  readonly providerOrgId: string;
  readonly lotId: string;
  readonly settlementDate: string;
  readonly netAmount: number;
}

export interface HoldLotForClaimCommand extends Command {
  readonly name: 'hold-lot-for-claim';
  readonly claimId: string;
  readonly providerOrgId: string;
  readonly lotId: string;
  readonly amount: number;
}

export interface ReleaseLotHoldCommand extends Command {
  readonly name: 'release-lot-hold';
  readonly claimId: string;
  readonly providerOrgId: string;
}

export interface ConvertEarningCommand extends Command {
  readonly name: 'convert-earning';
  readonly transferId: string;
  readonly providerOrgId: string;
  readonly targetOrgId: string;
  readonly lotId: string;
  readonly amount: number;
}

export interface SettleClaimAdjustmentCommand extends Command {
  readonly name: 'settle-claim-adjustment';
  readonly adjustmentId: string;
  readonly providerOrgId: string;
  readonly consumerOrgId: string;
  readonly claimId: string;
  readonly upheldAmount: number;
}

export interface PayOutDueEarningsCommand extends Command {
  readonly name: 'pay-out-due-earnings';
  readonly payoutBatchId: string;
  readonly providerOrgId: string;
}
