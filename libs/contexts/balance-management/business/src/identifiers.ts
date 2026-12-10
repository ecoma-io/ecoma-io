import { domainId, type DomainId } from '@workspace/business-primitives';

export type UsageAccountId = DomainId<'usage-account'>;
export type EarningsAccountId = DomainId<'earnings-account'>;

export function usageAccountId(orgId: string): UsageAccountId {
  return domainId('usage-account', orgId);
}

export function earningsAccountId(orgId: string): EarningsAccountId {
  return domainId('earnings-account', orgId);
}
