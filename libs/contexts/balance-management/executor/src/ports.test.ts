import { describe, expect, it } from 'vitest';
import {
  assertKycVerified,
  assertOrgsActive,
  assertSameIdentityOwnerConversion,
  type KycStatus,
  type KycStatusPort,
  type OrgDirectoryPort,
  type OrgRole,
  type OrgStatus,
} from './ports.ts';

interface OrgStub {
  readonly status?: OrgStatus;
  readonly identity?: string;
  readonly role?: OrgRole;
}

function directory(orgs: Record<string, OrgStub>): OrgDirectoryPort {
  return {
    statusOf: async (orgId) => orgs[orgId]?.status ?? 'active',
    identityOf: async (orgId) => orgs[orgId]?.identity,
    roleOf: async (orgId) => orgs[orgId]?.role,
  };
}

function kyc(statuses: Record<string, KycStatus>): KycStatusPort {
  return { statusOf: async (orgId) => statuses[orgId] ?? 'unverified' };
}

describe('assertOrgsActive', () => {
  it('passes active organizations through', async () => {
    const gate = await assertOrgsActive(
      directory({ 'acme-hq': { status: 'active' } }),
      ['acme-hq'],
    );
    expect(gate).toBeUndefined();
  });

  it('treats an unknown organization as active', async () => {
    const gate = await assertOrgsActive(directory({}), ['ghost']);
    expect(gate).toBeUndefined();
  });

  it('blocks a suspended organization as a conflict', async () => {
    const gate = await assertOrgsActive(
      directory({ 'acme-hq': { status: 'suspended' } }),
      ['acme-hq'],
    );
    expect(gate).toMatchObject({
      code: 'boundary.org-suspended',
      category: 'conflict',
    });
  });

  it('checks every named organization', async () => {
    const gate = await assertOrgsActive(
      directory({ 'acme-hq': {}, 'other-hq': { status: 'suspended' } }),
      ['acme-hq', 'other-hq'],
    );
    expect(gate).toMatchObject({ code: 'boundary.org-suspended' });
  });
});

describe('assertKycVerified', () => {
  it('passes verified KYC', async () => {
    const gate = await assertKycVerified(
      kyc({ 'acme-hq': 'verified' }),
      'acme-hq',
    );
    expect(gate).toBeUndefined();
  });

  it('blocks unverified KYC as a conflict', async () => {
    const gate = await assertKycVerified(kyc({}), 'acme-hq');
    expect(gate).toMatchObject({
      code: 'boundary.kyc-unverified',
      category: 'conflict',
    });
  });
});

describe('assertSameIdentityOwnerConversion', () => {
  const owners = directory({
    'acme-hq': { identity: 'acme', role: 'owner' },
    'acme-use': { identity: 'acme', role: 'owner' },
    'other-hq': { identity: 'other', role: 'owner' },
    deputy: { identity: 'acme', role: 'member' },
  });

  it('passes one ultimate identity with the owner role on both sides', async () => {
    const gate = await assertSameIdentityOwnerConversion(
      owners,
      'acme-hq',
      'acme-use',
    );
    expect(gate).toBeUndefined();
  });

  it('blocks differing ultimate identities', async () => {
    const gate = await assertSameIdentityOwnerConversion(
      owners,
      'acme-hq',
      'other-hq',
    );
    expect(gate).toMatchObject({
      code: 'boundary.identity-mismatch',
      category: 'validation',
    });
  });

  it('blocks an unknown provider identity', async () => {
    const gate = await assertSameIdentityOwnerConversion(
      owners,
      'ghost',
      'acme-use',
    );
    expect(gate).toMatchObject({ code: 'boundary.identity-mismatch' });
  });

  it('blocks a non-owner role on either side', async () => {
    const gate = await assertSameIdentityOwnerConversion(
      owners,
      'deputy',
      'acme-use',
    );
    expect(gate).toMatchObject({ code: 'boundary.owner-role-required' });
  });
});
