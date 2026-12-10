import { describe, expect, it } from 'vitest';
import { DomainIntegrityError, domainError } from './domain-error.ts';

describe('domainError', () => {
  it('creates a frozen error with frozen details', () => {
    const error = domainError('invariant', 'identity.otp.expired', 'Expired.', {
      expiredAt: '2026-01-01T00:00:00.000Z',
    });

    expect(error).toEqual({
      category: 'invariant',
      code: 'identity.otp.expired',
      message: 'Expired.',
      details: { expiredAt: '2026-01-01T00:00:00.000Z' },
    });
    expect(Object.isFrozen(error)).toBe(true);
    expect(Object.isFrozen(error.details)).toBe(true);
  });

  it('accepts multi-segment codes', () => {
    expect(
      domainError('conflict', 'identity.otp.consumed', 'Consumed.').code,
    ).toBe('identity.otp.consumed');
  });

  it.each(['identity', 'Identity.otp.expired', 'identity..expired', ''])(
    'rejects invalid code %s',
    (code) => {
      expect(() => domainError('validation', code, 'Invalid.')).toThrow(
        TypeError,
      );
    },
  );

  it('rejects an empty message', () => {
    expect(() =>
      domainError('validation', 'identity.otp.invalid-code', '  '),
    ).toThrow(TypeError);
  });
});

describe('DomainIntegrityError', () => {
  it('carries a stable name so corrupted state is distinguishable', () => {
    const error = new DomainIntegrityError('Corrupted snapshot.');

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('DomainIntegrityError');
    expect(error.message).toBe('Corrupted snapshot.');
  });
});
