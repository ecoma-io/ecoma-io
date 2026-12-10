import type { Result } from '@workspace/business-primitives';
import type {
  EarningsAccount,
  EarningsAccountState,
} from './earnings-account.ts';
import type { UsageAccount, UsageAccountState } from './usage-account.ts';

export interface UsageAccountRecord {
  readonly state: UsageAccountState;
  readonly version: number;
}

export interface UsageAccountRepository {
  findById(orgId: string): Promise<UsageAccount | undefined>;
  save(account: UsageAccount, expectedVersion: number): Promise<Result<void>>;
}

export interface EarningsAccountRecord {
  readonly state: EarningsAccountState;
  readonly version: number;
}

export interface EarningsAccountRepository {
  findById(providerOrgId: string): Promise<EarningsAccount | undefined>;
  save(
    account: EarningsAccount,
    expectedVersion: number,
  ): Promise<Result<void>>;
}
