import { domainError, err, ok } from '@workspace/business-primitives';
import type { KeyValueStore } from '@workspace/executor-primitives';
import {
  UsageAccount,
  usageAccountId,
  type EarningsAccountRecord,
  type UsageAccountRecord,
  type UsageAccountRepository,
} from '@workspace/balance-management-business';

export type BalanceAccountRecord = UsageAccountRecord | EarningsAccountRecord;

export function createUsageAccountRepository(
  store: KeyValueStore<BalanceAccountRecord>,
): UsageAccountRepository {
  return {
    findById: (orgId) => {
      const record = store.get(usageAccountId(orgId));
      const account =
        record !== undefined && 'orgId' in record.state
          ? UsageAccount.reconstitute(record.state, record.version)
          : undefined;
      return Promise.resolve(account);
    },
    save: (account, expectedVersion) => {
      const stored = store.get(account.id);
      const storedVersion = stored?.version ?? 0;
      if (storedVersion !== expectedVersion) {
        return Promise.resolve(
          err(
            domainError(
              'conflict',
              'balance.version-conflict',
              'The account changed concurrently; reload and retry.',
              { expectedVersion, storedVersion },
            ),
          ),
        );
      }
      store.set(account.id, {
        state: account.toState(),
        version: account.version,
      });
      return Promise.resolve(ok(undefined));
    },
  };
}
