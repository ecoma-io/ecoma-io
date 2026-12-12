import {
  AggregateRoot,
  domainError,
  err,
  ok,
  semanticId,
  type Result,
} from '@workspace/business-primitives';
import { BalanceManagementEvents } from './events.ts';
import { usageAccountId, type UsageAccountId } from './identifiers.ts';

export interface UsageAccountState {
  readonly orgId: string;
  readonly balance: number;
  readonly absorbedTotal: number;
  readonly appliedEventIds: readonly string[];
}

export interface CreditOutcome {
  readonly applied: boolean;
  readonly balanceAfter: number;
}

export interface ChargeOffOutcome {
  readonly applied: boolean;
  readonly absorbedAmount: number;
  readonly absorbedTotal: number;
}

export class UsageAccount extends AggregateRoot<UsageAccountId> {
  static semanticId = semanticId(
    'balance-management',
    'aggregate',
    'usage-account',
  );

  readonly orgId: string;
  #balance: number;
  #absorbedTotal: number;
  readonly #appliedEventIds: Set<string>;

  private constructor(
    id: UsageAccountId,
    version: number,
    orgId: string,
    balance: number,
    absorbedTotal: number,
    appliedEventIds: readonly string[],
  ) {
    super(id, version);
    this.orgId = orgId;
    this.#balance = balance;
    this.#absorbedTotal = absorbedTotal;
    this.#appliedEventIds = new Set(appliedEventIds);
  }

  static open(orgId: string): UsageAccount {
    return new UsageAccount(usageAccountId(orgId), 0, orgId, 0, 0, []);
  }

  static reconstitute(state: UsageAccountState, version: number): UsageAccount {
    return new UsageAccount(
      usageAccountId(state.orgId),
      version,
      state.orgId,
      state.balance,
      state.absorbedTotal,
      state.appliedEventIds,
    );
  }

  get balance(): number {
    return this.#balance;
  }

  get absorbedTotal(): number {
    return this.#absorbedTotal;
  }

  creditTopUp(
    eventId: string,
    amount: number,
    occurredAt: Date,
  ): Result<CreditOutcome> {
    return this.credit(
      BalanceManagementEvents.topUpCredited,
      eventId,
      amount,
      occurredAt,
    );
  }

  creditReward(
    eventId: string,
    amount: number,
    occurredAt: Date,
  ): Result<CreditOutcome> {
    return this.credit(
      BalanceManagementEvents.rewardCredited,
      eventId,
      amount,
      occurredAt,
    );
  }

  creditRefund(
    eventId: string,
    amount: number,
    occurredAt: Date,
  ): Result<CreditOutcome> {
    return this.credit(
      BalanceManagementEvents.refundCredited,
      eventId,
      amount,
      occurredAt,
    );
  }

  creditConversion(
    eventId: string,
    amount: number,
    occurredAt: Date,
  ): Result<CreditOutcome> {
    return this.credit(
      BalanceManagementEvents.conversionCredited,
      eventId,
      amount,
      occurredAt,
    );
  }

  debitConsumption(
    eventId: string,
    amount: number,
    occurredAt: Date,
  ): Result<CreditOutcome> {
    const amountFailure = this.assertPositiveAmount(amount);
    if (amountFailure !== undefined) {
      return amountFailure;
    }
    if (this.#appliedEventIds.has(eventId)) {
      return ok({ applied: false, balanceAfter: this.#balance });
    }
    const balanceAfter = this.#balance - amount;
    this.#balance = balanceAfter;
    this.#appliedEventIds.add(eventId);
    this.record(
      BalanceManagementEvents.consumptionDebited,
      { orgId: this.orgId, amount, balanceAfter, depleted: balanceAfter <= 0 },
      { eventId, occurredAt },
    );
    return ok({ applied: true, balanceAfter });
  }

  chargeOffDebt(eventId: string, occurredAt: Date): Result<ChargeOffOutcome> {
    if (this.#appliedEventIds.has(eventId)) {
      return ok({
        applied: false,
        absorbedAmount: 0,
        absorbedTotal: this.#absorbedTotal,
      });
    }
    if (this.#balance >= 0) {
      return err(
        domainError(
          'validation',
          'usage.no-debt',
          'There is no usage debt to charge off.',
        ),
      );
    }
    const absorbedAmount = -this.#balance;
    this.#balance = 0;
    this.#absorbedTotal += absorbedAmount;
    this.#appliedEventIds.add(eventId);
    this.record(
      BalanceManagementEvents.debtChargedOff,
      {
        orgId: this.orgId,
        absorbedAmount,
        absorbedTotal: this.#absorbedTotal,
      },
      { eventId, occurredAt },
    );
    return ok({
      applied: true,
      absorbedAmount,
      absorbedTotal: this.#absorbedTotal,
    });
  }

  toState(): UsageAccountState {
    return {
      orgId: this.orgId,
      balance: this.#balance,
      absorbedTotal: this.#absorbedTotal,
      appliedEventIds: [...this.#appliedEventIds],
    };
  }

  private credit(
    eventName: typeof BalanceManagementEvents.topUpCredited,
    eventId: string,
    amount: number,
    occurredAt: Date,
  ): Result<CreditOutcome> {
    const amountFailure = this.assertPositiveAmount(amount);
    if (amountFailure !== undefined) {
      return amountFailure;
    }
    if (this.#appliedEventIds.has(eventId)) {
      return ok({ applied: false, balanceAfter: this.#balance });
    }
    const balanceAfter = this.#balance + amount;
    this.#balance = balanceAfter;
    this.#appliedEventIds.add(eventId);
    this.record(
      eventName,
      { orgId: this.orgId, amount, balanceAfter },
      { eventId, occurredAt },
    );
    return ok({ applied: true, balanceAfter });
  }

  private assertPositiveAmount(
    amount: number,
  ): Result<CreditOutcome> | undefined {
    if (!Number.isInteger(amount) || amount <= 0) {
      return err(
        domainError(
          'validation',
          'usage.invalid-amount',
          'Amount must be a positive integer.',
          { amount },
        ),
      );
    }
    return undefined;
  }
}
