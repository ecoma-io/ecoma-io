import { describe, expect, it } from 'vitest';
import { Entity } from '../src/entity.ts';

class Account extends Entity {
  readonly scope: string;

  constructor(id: string) {
    super(id);
    this.scope = 'account';
  }
}

class Session extends Entity {
  readonly scope: string;

  constructor(id: string) {
    super(id);
    this.scope = 'session';
  }
}

describe('Entity', () => {
  it('compares identity within the same entity type', () => {
    expect(new Account('account:1').equals(new Account('account:1'))).toBe(
      true,
    );
    expect(new Account('account:1').equals(new Account('account:2'))).toBe(
      false,
    );
  });

  it('does not compare equal across entity types sharing an id', () => {
    expect(new Account('same').equals(new Session('same'))).toBe(false);
  });

  it('does not compare equal to arbitrary values', () => {
    expect(new Account('account:1').equals({ id: 'account:1' })).toBe(false);
    expect(new Account('account:1').equals(undefined)).toBe(false);
  });

  it('rejects an empty identity', () => {
    expect(() => new Account('  ')).toThrow(TypeError);
  });
});
