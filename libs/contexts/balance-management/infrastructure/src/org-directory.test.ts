import { describe, expect, it } from 'vitest';
import {
  createInMemoryKycStatus,
  createInMemoryOrgDirectory,
} from './org-directory.ts';

describe('createInMemoryOrgDirectory', () => {
  it('reports status, identity and role from fixtures', async () => {
    const directory = createInMemoryOrgDirectory([
      {
        orgId: 'acme-hq',
        status: 'suspended',
        identity: 'acme',
        role: 'owner',
      },
    ]);

    expect(await directory.statusOf('acme-hq')).toBe('suspended');
    expect(await directory.identityOf('acme-hq')).toBe('acme');
    expect(await directory.roleOf('acme-hq')).toBe('owner');
  });

  it('treats an unknown org as active without identity', async () => {
    const directory = createInMemoryOrgDirectory([]);

    expect(await directory.statusOf('ghost')).toBe('active');
    expect(await directory.identityOf('ghost')).toBeUndefined();
    expect(await directory.roleOf('ghost')).toBeUndefined();
  });
});

describe('createInMemoryKycStatus', () => {
  it('defaults to unverified and reports fixtures', async () => {
    const kyc = createInMemoryKycStatus([
      { orgId: 'provider-1', status: 'verified' },
    ]);

    expect(await kyc.statusOf('provider-1')).toBe('verified');
    expect(await kyc.statusOf('provider-2')).toBe('unverified');
  });
});
