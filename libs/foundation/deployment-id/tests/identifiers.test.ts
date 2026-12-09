import { describe, expect, it } from 'vitest';

import {
  PG_IDENTIFIER_MAX,
  decodeLocalSchema,
  envRole,
  envTokens,
  isEnvToken,
  isPersistentEnv,
  localRole,
  localSchema,
  previewRole,
  previewSchema,
  previewStack,
  quoteIdentifier,
  roleSearchPath,
} from '../index';

describe('env tokens', () => {
  it('exposes the four deployment environment tokens', () => {
    expect(envTokens()).toEqual(['local', 'preview', 'staging', 'prod']);
  });

  it.each([['local'], ['preview'], ['staging'], ['prod']])(
    'accepts %s',
    (token) => {
      expect(isEnvToken(token)).toBe(true);
    },
  );

  it.each([['qa'], ['production'], ['']])('rejects %s', (token) => {
    expect(isEnvToken(token)).toBe(false);
  });

  it('narrows staging and prod as persistent environments', () => {
    expect(isPersistentEnv('staging')).toBe(true);
    expect(isPersistentEnv('prod')).toBe(true);
    expect(isPersistentEnv('preview')).toBe(false);
    expect(isPersistentEnv('local')).toBe(false);
  });
});

describe('preview identifiers', () => {
  it.each([
    [1, 'pr_1', 'pr-1', 'pr_1_rw'],
    [42, 'pr_42', 'pr-42', 'pr_42_rw'],
    [9876, 'pr_9876', 'pr-9876', 'pr_9876_rw'],
  ])('derives schema, stack and role from pr %i', (pr, schema, stack, role) => {
    expect(previewSchema(pr)).toBe(schema);
    expect(previewStack(pr)).toBe(stack);
    expect(previewRole(pr)).toBe(role);
  });

  it.each([[0], [-3], [1.5], [Number.NaN]])(
    'throws for invalid pr %n',
    (pr) => {
      expect(() => previewSchema(pr)).toThrow(RangeError);
      expect(() => previewStack(pr)).toThrow(RangeError);
      expect(() => previewRole(pr)).toThrow(RangeError);
    },
  );
});

describe('persistent environment identifiers', () => {
  it('derives roles from the environment token', () => {
    expect(envRole('staging')).toBe('staging_rw');
    expect(envRole('prod')).toBe('prod_rw');
  });
});

describe('local identifiers', () => {
  it('encodes the worktree path as a reversible quoted-safe prefix', () => {
    const schema = localSchema('/home/johnitvn/orca/workspaces/ecoma-io/prawn');

    expect(schema).toMatch(/^local_[A-Za-z0-9_-]+$/);
    expect(schema.length).toBeLessThanOrEqual(PG_IDENTIFIER_MAX);
    expect(decodeLocalSchema(schema)).toBe(
      '/home/johnitvn/orca/workspaces/ecoma-io/pr',
    );
  });

  it('keeps the full encoding for short paths', () => {
    const schema = localSchema('/wt/a');

    expect(decodeLocalSchema(schema)).toBe('/wt/a');
  });

  it('is deterministic for the same path', () => {
    expect(localSchema('/wt/a')).toBe(localSchema('/wt/a'));
  });

  it('stays within the PG identifier limit for long paths', () => {
    const longPath = `/very/deep/${'segment/'.repeat(12)}worktree`;

    expect(localSchema(longPath).length).toBeLessThanOrEqual(PG_IDENTIFIER_MAX);
  });

  it('uses the schema name as the role name', () => {
    const schema = localSchema('/wt/a');

    expect(localRole('/wt/a')).toBe(schema);
  });

  it('distinguishes sibling worktrees', () => {
    expect(localSchema('/wt/a')).not.toBe(localSchema('/wt/b'));
  });

  it('throws for an empty path', () => {
    expect(() => localSchema('')).toThrow(
      'worktreePath must be a non-empty string',
    );
  });

  it('round-trips paths containing unicode and base64-url unsafe bytes', () => {
    const schema = localSchema('/wt/tròi-đất a+b');

    expect(decodeLocalSchema(schema)).toBe('/wt/tròi-đất a+b');
  });
});

describe('sql fragments', () => {
  it('builds the role search path with public last for extensions', () => {
    expect(roleSearchPath('pr_42')).toBe('pr_42, public');
  });

  it('doubles embedded quotes when quoting identifiers', () => {
    expect(quoteIdentifier('pr_42')).toBe('"pr_42"');
    expect(quoteIdentifier('lo"cal')).toBe('"lo""cal"');
  });
});
