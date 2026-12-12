import {
  domainError,
  semanticId,
  type DomainError,
} from '@workspace/business-primitives';

export const orgDirectorySemanticId = semanticId(
  'balance-management',
  'port',
  'org-directory',
);
export const kycStatusSemanticId = semanticId(
  'balance-management',
  'port',
  'kyc-status',
);
export const transactionLogSemanticId = semanticId(
  'balance-management',
  'port',
  'transaction-log',
);
export const usageAccountRepositorySemanticId = semanticId(
  'balance-management',
  'port',
  'usage-account-repository',
);
export const earningsAccountRepositorySemanticId = semanticId(
  'balance-management',
  'port',
  'earnings-account-repository',
);

export type OrgStatus = 'active' | 'suspended';
export type OrgRole = 'owner' | 'member';
export type KycStatus = 'verified' | 'unverified';

export interface OrgDirectoryPort {
  statusOf(orgId: string): Promise<OrgStatus>;
  identityOf(orgId: string): Promise<string | undefined>;
  roleOf(orgId: string): Promise<OrgRole | undefined>;
}

export interface KycStatusPort {
  statusOf(orgId: string): Promise<KycStatus>;
}

export type TransactionDirection = 'in' | 'out';

export interface TransactionEntry {
  readonly eventId: string;
  readonly name: string;
  readonly direction: TransactionDirection;
  readonly amount: number;
  readonly occurredAt: string;
}

export interface TransactionFilter {
  readonly directions?: readonly TransactionDirection[];
  readonly from?: string;
  readonly to?: string;
}

export interface TransactionLogPort {
  byOrg(
    orgId: string,
    filter?: TransactionFilter,
  ): Promise<readonly TransactionEntry[]>;
}

const boundaryCategories = {
  'boundary.org-suspended': 'conflict',
  'boundary.kyc-unverified': 'conflict',
  'boundary.identity-mismatch': 'validation',
  'boundary.owner-role-required': 'validation',
} as const satisfies Record<string, DomainError['category']>;

export type BoundaryErrorCode = keyof typeof boundaryCategories;

export function boundaryError(
  code: BoundaryErrorCode,
  message: string,
  details?: Readonly<Record<string, unknown>>,
): DomainError {
  return domainError(boundaryCategories[code], code, message, details);
}

export async function assertOrgsActive(
  directory: OrgDirectoryPort,
  orgIds: readonly string[],
): Promise<DomainError | undefined> {
  for (const orgId of orgIds) {
    if ((await directory.statusOf(orgId)) === 'suspended') {
      return boundaryError(
        'boundary.org-suspended',
        'The organization is suspended; balance commands are blocked.',
        { orgId },
      );
    }
  }
  return undefined;
}

export async function assertKycVerified(
  kyc: KycStatusPort,
  orgId: string,
): Promise<DomainError | undefined> {
  if ((await kyc.statusOf(orgId)) !== 'verified') {
    return boundaryError(
      'boundary.kyc-unverified',
      'Payout requires verified KYC on the provider organization.',
      { orgId },
    );
  }
  return undefined;
}

export async function assertSameIdentityOwnerConversion(
  directory: OrgDirectoryPort,
  providerOrgId: string,
  targetOrgId: string,
): Promise<DomainError | undefined> {
  const providerIdentity = await directory.identityOf(providerOrgId);
  const targetIdentity = await directory.identityOf(targetOrgId);
  if (providerIdentity === undefined || providerIdentity !== targetIdentity) {
    return boundaryError(
      'boundary.identity-mismatch',
      'Conversion requires both organizations to share one ultimate identity.',
      { providerOrgId, targetOrgId },
    );
  }
  const providerRole = await directory.roleOf(providerOrgId);
  const targetRole = await directory.roleOf(targetOrgId);
  if (providerRole !== 'owner' || targetRole !== 'owner') {
    return boundaryError(
      'boundary.owner-role-required',
      'Conversion requires the owner role on both organizations.',
      { providerOrgId, targetOrgId },
    );
  }
  return undefined;
}
