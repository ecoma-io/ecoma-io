import { ok } from '@workspace/business-primitives';
import type { Clock, QueryHandler } from '@workspace/executor-primitives';
import type {
  EarningsAccountRepository,
  SettlementLotState,
  UsageAccountRepository,
} from '@workspace/balance-management-business';
import type { TransactionLogPort } from './ports.ts';
import type {
  BalanceSnapshot,
  BalancesByOrgQuery,
  LotStatement,
  LotView,
  LotsByOrgQuery,
  TransactionStatement,
  TransactionsByOrgQuery,
} from './queries.ts';

export interface QueryHandlerDeps {
  readonly usageAccounts: UsageAccountRepository;
  readonly earningsAccounts: EarningsAccountRepository;
  readonly transactionLog: TransactionLogPort;
  readonly clock: Clock;
}

const fifteenDaysMs = 15 * 24 * 60 * 60 * 1000;
const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

export function createBalancesByOrgHandler(
  deps: QueryHandlerDeps,
): QueryHandler<BalancesByOrgQuery, BalanceSnapshot> {
  return {
    handle: async (query) => {
      const usage = await deps.usageAccounts.findById(query.orgId);
      const earnings = await deps.earningsAccounts.findById(query.orgId);
      const now = deps.clock.now();
      const usageBalance = usage?.balance ?? 0;
      return ok({
        orgId: query.orgId,
        usageBalance,
        usageDebt: Math.max(0, -usageBalance),
        earningBalance: earnings?.earningBalance ?? 0,
        payableBalance: earnings?.payableBalance(now) ?? 0,
      });
    },
  };
}

export function createTransactionsByOrgHandler(
  deps: QueryHandlerDeps,
): QueryHandler<TransactionsByOrgQuery, TransactionStatement> {
  return {
    handle: async (query) => {
      const entries = await deps.transactionLog.byOrg(
        query.orgId,
        query.filter,
      );
      return ok({ orgId: query.orgId, entries });
    },
  };
}

export function createLotsByOrgHandler(
  deps: QueryHandlerDeps,
): QueryHandler<LotsByOrgQuery, LotStatement> {
  return {
    handle: async (query) => {
      const earnings = await deps.earningsAccounts.findById(
        query.providerOrgId,
      );
      const now = deps.clock.now();
      const lots = (earnings?.lots ?? []).map((lot) =>
        toLotView(lot, now.getTime()),
      );
      return ok({ providerOrgId: query.providerOrgId, lots });
    },
  };
}

function toLotView(lot: SettlementLotState, nowMs: number): LotView {
  const remainder = lot.amount - lot.convertedAmount;
  return {
    lotId: lot.lotId,
    settlementDate: lot.settlementDate,
    amount: lot.amount,
    convertedAmount: lot.convertedAmount,
    heldAmount: lot.heldAmount,
    paidOut: lot.paidOut,
    convertibleNow:
      !lot.paidOut && nowMs >= Date.parse(lot.settlementDate) + fifteenDaysMs
        ? remainder - lot.heldAmount
        : 0,
    payableNow:
      !lot.paidOut && nowMs >= Date.parse(lot.settlementDate) + thirtyDaysMs
        ? remainder
        : 0,
  };
}
