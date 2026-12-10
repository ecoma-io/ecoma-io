import type { DomainEvent } from '@workspace/business-primitives';
import type { DomainEventDispatcher } from '@workspace/executor-primitives';
import type {
  TransactionDirection,
  TransactionEntry,
  TransactionFilter,
  TransactionLogPort,
} from '@workspace/balance-management-executor';

interface EntrySpec {
  readonly orgId: string;
  readonly direction: TransactionDirection;
  readonly amount: number;
}

const inEvents = new Set([
  'balance-management:domain-event:top-up-credited',
  'balance-management:domain-event:reward-credited',
  'balance-management:domain-event:refund-credited',
  'balance-management:domain-event:conversion-credited',
  'balance-management:domain-event:lot-recorded',
]);

const skipEvents = new Set([
  'balance-management:domain-event:lot-held',
  'balance-management:domain-event:lot-hold-released',
]);

function toEntrySpec(event: DomainEvent): EntrySpec | undefined {
  const name = event.name;
  if (skipEvents.has(name)) {
    return undefined;
  }
  const payload = event.payload as Record<string, unknown>;
  const providerOrgId = payload.providerOrgId;
  if (typeof providerOrgId === 'string') {
    return {
      orgId: providerOrgId,
      direction: inEvents.has(name) ? 'in' : 'out',
      amount: amountOf(payload),
    };
  }
  const orgId = payload.orgId;
  if (typeof orgId === 'string') {
    return {
      orgId,
      direction: inEvents.has(name) ? 'in' : 'out',
      amount: amountOf(payload),
    };
  }
  return undefined;
}

function amountOf(payload: Record<string, unknown>): number {
  const amount = payload.amount;
  if (typeof amount === 'number') {
    return amount;
  }
  const netAmount = payload.netAmount;
  if (typeof netAmount === 'number') {
    return netAmount;
  }
  const absorbedAmount = payload.absorbedAmount;
  if (typeof absorbedAmount === 'number') {
    return absorbedAmount;
  }
  const entries = payload.entries;
  if (Array.isArray(entries)) {
    let total = 0;
    for (const entry of entries) {
      if (typeof entry === 'object' && entry !== null) {
        const amount = (entry as Record<string, unknown>).amount;
        if (typeof amount === 'number') {
          total += amount;
        }
      }
    }
    return total;
  }
  return 0;
}

export function createTransactionLog(): DomainEventDispatcher &
  TransactionLogPort {
  const entries = new Map<string, TransactionEntry[]>();

  const dispatch = (events: readonly DomainEvent[]): Promise<void> => {
    for (const event of events) {
      const spec = toEntrySpec(event);
      if (spec === undefined) {
        continue;
      }
      const existing = entries.get(spec.orgId) ?? [];
      existing.push({
        eventId: event.eventId,
        name: event.name,
        direction: spec.direction,
        amount: spec.amount,
        occurredAt: event.occurredAt.toISOString(),
      });
      entries.set(spec.orgId, existing);
    }
    return Promise.resolve();
  };

  const byOrg = (
    orgId: string,
    filter?: TransactionFilter,
  ): Promise<readonly TransactionEntry[]> => {
    const orgEntries = entries.get(orgId) ?? [];
    const filtered = orgEntries.filter(
      (entry) =>
        (filter?.directions === undefined ||
          filter.directions.includes(entry.direction)) &&
        (filter?.from === undefined || entry.occurredAt >= filter.from) &&
        (filter?.to === undefined || entry.occurredAt <= filter.to),
    );
    filtered.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
    return Promise.resolve(filtered);
  };

  return { dispatch, byOrg };
}
