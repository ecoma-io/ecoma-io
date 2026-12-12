import {
  AggregateRoot,
  domainError,
  err,
  ok,
  semanticId,
  type Result,
} from '@workspace/business-primitives';
import { BalanceManagementEvents } from './events.ts';
import { earningsAccountId, type EarningsAccountId } from './identifiers.ts';

export interface SettlementLotState {
  readonly lotId: string;
  readonly settlementDate: string;
  readonly amount: number;
  readonly convertedAmount: number;
  readonly heldAmount: number;
  readonly paidOut: boolean;
}

export interface LotHoldState {
  readonly claimId: string;
  readonly lotId: string;
  readonly amount: number;
}

export interface EarningsAccountState {
  readonly providerOrgId: string;
  readonly lots: readonly SettlementLotState[];
  readonly holds: readonly LotHoldState[];
  readonly paidOutTotal: number;
  readonly appliedEventIds: readonly string[];
}

export interface RecordLotInput {
  readonly eventId: string;
  readonly lotId: string;
  readonly settlementDate: string;
  readonly netAmount: number;
}

export interface RecordLotOutcome {
  readonly applied: boolean;
  readonly lotId: string;
}

export interface HoldLotInput {
  readonly claimId: string;
  readonly lotId: string;
  readonly amount: number;
}

export interface HoldLotOutcome {
  readonly applied: boolean;
}

export interface ReleaseLotHoldOutcome {
  readonly applied: boolean;
}

export interface ConvertLotInput {
  readonly transferId: string;
  readonly lotId: string;
  readonly amount: number;
  readonly targetOrgId: string;
  readonly now: Date;
}

export interface ConvertLotOutcome {
  readonly applied: boolean;
  readonly convertedAmount: number;
}

export interface AdjustLotInput {
  readonly adjustmentId: string;
  readonly claimId: string;
  readonly upheldAmount: number;
  readonly consumerOrgId: string;
  readonly occurredAt: Date;
}

export interface AdjustLotOutcome {
  readonly applied: boolean;
}

export interface PayDueLotsInput {
  readonly payoutBatchId: string;
  readonly now: Date;
}

export interface PaidLotEntry {
  readonly lotId: string;
  readonly amount: number;
}

export interface PayDueLotsOutcome {
  readonly applied: boolean;
  readonly entries: readonly PaidLotEntry[];
}

export const twentyOneDaysMs = 21 * 24 * 60 * 60 * 1000;
export const twentyEightDaysMs = 28 * 24 * 60 * 60 * 1000;

export class EarningsAccount extends AggregateRoot<EarningsAccountId> {
  static semanticId = semanticId(
    'balance-management',
    'aggregate',
    'earnings-account',
  );

  readonly providerOrgId: string;
  #lots: SettlementLotState[];
  #holds: LotHoldState[];
  #paidOutTotal: number;
  readonly #appliedEventIds: Set<string>;

  private constructor(
    id: EarningsAccountId,
    version: number,
    providerOrgId: string,
    lots: readonly SettlementLotState[],
    holds: readonly LotHoldState[],
    paidOutTotal: number,
    appliedEventIds: readonly string[],
  ) {
    super(id, version);
    this.providerOrgId = providerOrgId;
    this.#lots = [...lots];
    this.#holds = [...holds];
    this.#paidOutTotal = paidOutTotal;
    this.#appliedEventIds = new Set(appliedEventIds);
  }

  static open(providerOrgId: string): EarningsAccount {
    return new EarningsAccount(
      earningsAccountId(providerOrgId),
      0,
      providerOrgId,
      [],
      [],
      0,
      [],
    );
  }

  static reconstitute(
    state: EarningsAccountState,
    version: number,
  ): EarningsAccount {
    return new EarningsAccount(
      earningsAccountId(state.providerOrgId),
      version,
      state.providerOrgId,
      state.lots,
      state.holds,
      state.paidOutTotal,
      state.appliedEventIds,
    );
  }

  get lots(): readonly SettlementLotState[] {
    return [...this.#lots];
  }

  get holds(): readonly LotHoldState[] {
    return [...this.#holds];
  }

  get paidOutTotal(): number {
    return this.#paidOutTotal;
  }

  get earningBalance(): number {
    return this.#lots
      .filter((lot) => !lot.paidOut)
      .reduce((sum, lot) => sum + lot.amount - lot.convertedAmount, 0);
  }

  payableBalance(now: Date): number {
    return this.#lots
      .filter(
        (lot) =>
          !lot.paidOut && isMature(lot.settlementDate, twentyEightDaysMs, now),
      )
      .reduce((sum, lot) => sum + lot.amount - lot.convertedAmount, 0);
  }

  recordLot(input: RecordLotInput, occurredAt: Date): Result<RecordLotOutcome> {
    if (this.#appliedEventIds.has(input.eventId)) {
      return ok({ applied: false, lotId: input.lotId });
    }
    const amountFailure = assertPositiveAmount(input.netAmount);
    if (amountFailure !== undefined) {
      return amountFailure;
    }
    if (this.#lots.some((lot) => lot.lotId === input.lotId)) {
      return err(
        domainError(
          'conflict',
          'earnings.lot-exists',
          'A settlement lot with this id already exists.',
          { lotId: input.lotId },
        ),
      );
    }
    this.#lots = [
      ...this.#lots,
      {
        lotId: input.lotId,
        settlementDate: input.settlementDate,
        amount: input.netAmount,
        convertedAmount: 0,
        heldAmount: 0,
        paidOut: false,
      },
    ];
    this.#appliedEventIds.add(input.eventId);
    this.record(
      BalanceManagementEvents.lotRecorded,
      {
        providerOrgId: this.providerOrgId,
        lotId: input.lotId,
        settlementDate: input.settlementDate,
        netAmount: input.netAmount,
      },
      { eventId: input.eventId, occurredAt },
    );
    return ok({ applied: true, lotId: input.lotId });
  }

  holdLotPortion(
    input: HoldLotInput,
    occurredAt: Date,
  ): Result<HoldLotOutcome> {
    const lot = this.#lots.find((entry) => entry.lotId === input.lotId);
    if (lot === undefined) {
      return err(
        domainError(
          'not-found',
          'earnings.lot-not-found',
          'Settlement lot not found.',
          { lotId: input.lotId },
        ),
      );
    }
    if (this.#holds.some((hold) => hold.claimId === input.claimId)) {
      return ok({ applied: false });
    }
    if (lot.paidOut) {
      return err(
        domainError(
          'conflict',
          'earnings.lot-already-paid',
          'Settlement lot has already been paid out.',
          { lotId: input.lotId },
        ),
      );
    }
    const amountFailure = assertPositiveAmount(input.amount);
    if (amountFailure !== undefined) {
      return amountFailure;
    }
    const available = lot.amount - lot.convertedAmount - lot.heldAmount;
    if (input.amount > available) {
      return err(
        domainError(
          'invariant',
          'earnings.hold-exceeds-available',
          'Claim hold exceeds the convertible lot remainder.',
          { lotId: input.lotId, available, requested: input.amount },
        ),
      );
    }
    this.#lots = this.#lots.map((entry) =>
      entry.lotId === input.lotId
        ? { ...entry, heldAmount: entry.heldAmount + input.amount }
        : entry,
    );
    this.#holds = [
      ...this.#holds,
      { claimId: input.claimId, lotId: input.lotId, amount: input.amount },
    ];
    this.record(
      BalanceManagementEvents.lotHeld,
      {
        providerOrgId: this.providerOrgId,
        claimId: input.claimId,
        lotId: input.lotId,
        amount: input.amount,
      },
      { eventId: `hold:${input.claimId}`, occurredAt },
    );
    return ok({ applied: true });
  }

  releaseLotHold(
    claimId: string,
    occurredAt: Date,
  ): Result<ReleaseLotHoldOutcome> {
    const hold = this.#holds.find((entry) => entry.claimId === claimId);
    if (hold === undefined) {
      return err(
        domainError(
          'not-found',
          'earnings.hold-not-found',
          'No open claim hold under this id.',
          { claimId },
        ),
      );
    }
    this.#lots = this.#lots.map((entry) =>
      entry.lotId === hold.lotId
        ? { ...entry, heldAmount: entry.heldAmount - hold.amount }
        : entry,
    );
    this.#holds = this.#holds.filter((entry) => entry.claimId !== claimId);
    this.record(
      BalanceManagementEvents.lotHoldReleased,
      {
        providerOrgId: this.providerOrgId,
        claimId,
        lotId: hold.lotId,
        amount: hold.amount,
      },
      { eventId: `release:${claimId}`, occurredAt },
    );
    return ok({ applied: true });
  }

  convertLot(input: ConvertLotInput): Result<ConvertLotOutcome> {
    const lot = this.#lots.find((entry) => entry.lotId === input.lotId);
    if (lot === undefined) {
      return err(
        domainError(
          'not-found',
          'earnings.lot-not-found',
          'Settlement lot not found.',
          { lotId: input.lotId },
        ),
      );
    }
    if (this.#appliedEventIds.has(input.transferId)) {
      return ok({ applied: false, convertedAmount: lot.convertedAmount });
    }
    if (lot.paidOut) {
      return err(
        domainError(
          'conflict',
          'earnings.lot-already-paid',
          'Settlement lot has already been paid out.',
          { lotId: input.lotId },
        ),
      );
    }
    if (!isMature(lot.settlementDate, twentyOneDaysMs, input.now)) {
      return err(
        domainError(
          'invariant',
          'earnings.lot-not-mature',
          'Settlement lot is not twenty-one days past settlement yet.',
          { lotId: input.lotId, settlementDate: lot.settlementDate },
        ),
      );
    }
    const amountFailure = assertPositiveAmount(input.amount);
    if (amountFailure !== undefined) {
      return amountFailure;
    }
    const convertible = lot.amount - lot.convertedAmount - lot.heldAmount;
    if (input.amount > convertible) {
      return err(
        domainError(
          'invariant',
          'earnings.insufficient-convertible',
          'Conversion exceeds the convertible lot remainder.',
          { lotId: input.lotId, convertible, requested: input.amount },
        ),
      );
    }
    this.#lots = this.#lots.map((entry) =>
      entry.lotId === input.lotId
        ? { ...entry, convertedAmount: entry.convertedAmount + input.amount }
        : entry,
    );
    this.#appliedEventIds.add(input.transferId);
    this.record(
      BalanceManagementEvents.earningConverted,
      {
        providerOrgId: this.providerOrgId,
        transferId: input.transferId,
        lotId: input.lotId,
        amount: input.amount,
        targetOrgId: input.targetOrgId,
      },
      { eventId: input.transferId, occurredAt: input.now },
    );
    return ok({ applied: true, convertedAmount: input.amount });
  }

  adjustLotForClaim(input: AdjustLotInput): Result<AdjustLotOutcome> {
    if (this.#appliedEventIds.has(input.adjustmentId)) {
      return ok({ applied: false });
    }
    const hold = this.#holds.find((entry) => entry.claimId === input.claimId);
    if (hold === undefined) {
      return err(
        domainError(
          'not-found',
          'earnings.hold-not-found',
          'No open claim hold under this id.',
          { claimId: input.claimId },
        ),
      );
    }
    const targetLot = this.#lots.find((entry) => entry.lotId === hold.lotId);
    if (targetLot?.paidOut) {
      return err(
        domainError(
          'conflict',
          'earnings.lot-already-paid',
          'Settlement lot has already been paid out.',
          { lotId: hold.lotId },
        ),
      );
    }
    const amountFailure = assertPositiveAmount(input.upheldAmount);
    if (amountFailure !== undefined) {
      return amountFailure;
    }
    if (input.upheldAmount > hold.amount) {
      return err(
        domainError(
          'invariant',
          'earnings.adjustment-exceeds-hold',
          'Claim adjustment exceeds the held portion.',
          {
            claimId: input.claimId,
            held: hold.amount,
            upheld: input.upheldAmount,
          },
        ),
      );
    }
    this.#lots = this.#lots.map((entry) =>
      entry.lotId === hold.lotId
        ? {
            ...entry,
            amount: entry.amount - input.upheldAmount,
            heldAmount: entry.heldAmount - input.upheldAmount,
          }
        : entry,
    );
    this.#holds = this.#holds
      .map((entry) =>
        entry.claimId === input.claimId
          ? { ...entry, amount: entry.amount - input.upheldAmount }
          : entry,
      )
      .filter((entry) => entry.amount > 0);
    this.#appliedEventIds.add(input.adjustmentId);
    this.record(
      BalanceManagementEvents.lotAdjusted,
      {
        providerOrgId: this.providerOrgId,
        adjustmentId: input.adjustmentId,
        claimId: input.claimId,
        lotId: hold.lotId,
        upheldAmount: input.upheldAmount,
        consumerOrgId: input.consumerOrgId,
      },
      { eventId: input.adjustmentId, occurredAt: input.occurredAt },
    );
    return ok({ applied: true });
  }

  payDueLots(input: PayDueLotsInput): Result<PayDueLotsOutcome> {
    if (this.#appliedEventIds.has(input.payoutBatchId)) {
      return ok({ applied: false, entries: [] });
    }
    const entries: PaidLotEntry[] = [];
    this.#lots = this.#lots.map((lot) => {
      if (
        lot.paidOut ||
        lot.heldAmount > 0 ||
        !isMature(lot.settlementDate, twentyEightDaysMs, input.now)
      ) {
        return lot;
      }
      const remainder = lot.amount - lot.convertedAmount;
      if (remainder > 0) {
        entries.push({ lotId: lot.lotId, amount: remainder });
      }
      return { ...lot, paidOut: true };
    });
    if (entries.length === 0) {
      return ok({ applied: false, entries: [] });
    }
    this.#paidOutTotal += entries.reduce((sum, entry) => sum + entry.amount, 0);
    this.#appliedEventIds.add(input.payoutBatchId);
    this.record(
      BalanceManagementEvents.lotPaidOut,
      {
        providerOrgId: this.providerOrgId,
        payoutBatchId: input.payoutBatchId,
        entries,
      },
      { eventId: input.payoutBatchId, occurredAt: input.now },
    );
    return ok({ applied: true, entries });
  }

  toState(): EarningsAccountState {
    return {
      providerOrgId: this.providerOrgId,
      lots: this.#lots.map((lot) => ({ ...lot })),
      holds: this.#holds.map((hold) => ({ ...hold })),
      paidOutTotal: this.#paidOutTotal,
      appliedEventIds: [...this.#appliedEventIds],
    };
  }
}

function isMature(
  settlementDate: string,
  windowMs: number,
  now: Date,
): boolean {
  return now.getTime() >= Date.parse(settlementDate) + windowMs;
}

function assertPositiveAmount(amount: number): Result<never> | undefined {
  if (!Number.isInteger(amount) || amount <= 0) {
    return err(
      domainError(
        'validation',
        'earnings.invalid-amount',
        'Amount must be a positive integer.',
        { amount },
      ),
    );
  }
  return undefined;
}
