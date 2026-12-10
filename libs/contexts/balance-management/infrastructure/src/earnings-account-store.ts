import { domainError, err, ok } from '@workspace/business-primitives';
import type { KeyValueStore } from '@workspace/executor-primitives';
import {
  EarningsAccount,
  earningsAccountId,
  type EarningsAccountRepository,
} from '@workspace/balance-management-business';
import type { BalanceAccountRecord } from './usage-account-store.ts';

export function createEarningsAccountRepository(
  store: KeyValueStore<BalanceAccountRecord>,
): EarningsAccountRepository {
  return {
    findById: (providerOrgId) => {
      const record = store.get(earningsAccountId(providerOrgId));
      const account =
        record !== undefined && 'providerOrgId' in record.state
          ? EarningsAccount.reconstitute(record.state, record.version)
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
