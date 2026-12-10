import type {
  KycStatus,
  KycStatusPort,
  OrgDirectoryPort,
  OrgRole,
  OrgStatus,
} from '@workspace/balance-management-executor';

export interface OrgFixture {
  readonly orgId: string;
  readonly status: OrgStatus;
  readonly identity: string;
  readonly role: OrgRole;
}

export interface KycFixture {
  readonly orgId: string;
  readonly status: KycStatus;
}

export function createInMemoryOrgDirectory(
  entries: readonly OrgFixture[],
): OrgDirectoryPort {
  const byOrg = new Map(entries.map((entry) => [entry.orgId, entry]));
  return {
    statusOf: (orgId) => Promise.resolve(byOrg.get(orgId)?.status ?? 'active'),
    identityOf: (orgId) => Promise.resolve(byOrg.get(orgId)?.identity),
    roleOf: (orgId) => Promise.resolve(byOrg.get(orgId)?.role),
  };
}

export function createInMemoryKycStatus(
  entries: readonly KycFixture[],
): KycStatusPort {
  const byOrg = new Map(entries.map((entry) => [entry.orgId, entry]));
  return {
    statusOf: (orgId) =>
      Promise.resolve(byOrg.get(orgId)?.status ?? 'unverified'),
  };
}
