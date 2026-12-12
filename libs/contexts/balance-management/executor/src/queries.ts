import { semanticId } from '@workspace/business-primitives';
import type { Query } from '@workspace/executor-primitives';
import type { TransactionEntry, TransactionFilter } from './ports.ts';

export const balancesByOrgSemanticId = semanticId(
  'balance-management',
  'query',
  'balances-by-org',
);
export const transactionsByOrgSemanticId = semanticId(
  'balance-management',
  'query',
  'transactions-by-org',
);
export const lotsByOrgSemanticId = semanticId(
  'balance-management',
  'query',
  'lots-by-org',
);

export interface BalancesByOrgQuery extends Query {
  readonly name: 'balances-by-org';
  readonly orgId: string;
}

export interface BalanceSnapshot {
  readonly orgId: string;
  readonly usageBalance: number;
  readonly usageDebt: number;
  readonly earningBalance: number;
  readonly payableBalance: number;
}

export interface TransactionsByOrgQuery extends Query {
  readonly name: 'transactions-by-org';
  readonly orgId: string;
  readonly filter?: TransactionFilter;
}

export interface TransactionStatement {
  readonly orgId: string;
  readonly entries: readonly TransactionEntry[];
}

export interface LotsByOrgQuery extends Query {
  readonly name: 'lots-by-org';
  readonly providerOrgId: string;
}

export interface LotView {
  readonly lotId: string;
  readonly settlementDate: string;
  readonly amount: number;
  readonly convertedAmount: number;
  readonly heldAmount: number;
  readonly paidOut: boolean;
  readonly convertibleNow: number;
  readonly payableNow: number;
}

export interface LotStatement {
  readonly providerOrgId: string;
  readonly lots: readonly LotView[];
}
