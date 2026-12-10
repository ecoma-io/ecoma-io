import { describe, expect, it } from 'vitest';
import { err, isErr, isOk, ok, unwrap, unwrapErr } from './result.ts';

describe('Result', () => {
  it('marks a success and exposes its value', () => {
    const result = ok(42);

    expect(isOk(result)).toBe(true);
    expect(isErr(result)).toBe(false);
    expect(result).toEqual({ ok: true, value: 42 });
  });

  it('marks a failure and exposes its error', () => {
    const result = err({ code: 'identity.otp.expired' });

    expect(isErr(result)).toBe(true);
    expect(isOk(result)).toBe(false);
    expect(result).toEqual({
      ok: false,
      error: { code: 'identity.otp.expired' },
    });
  });

  it('supports falsy success values', () => {
    expect(isOk(ok(0))).toBe(true);
    expect(isOk(ok(false))).toBe(true);
    expect(isOk(ok(null))).toBe(true);
  });

  it('unwraps success and failure branches', () => {
    expect(unwrap(ok(42))).toBe(42);
    expect(unwrapErr(err('failed'))).toBe('failed');
  });

  it('throws when unwrapping the wrong branch', () => {
    expect(() => unwrap(err('failed'))).toThrow(
      'Expected a successful result.',
    );
    expect(() => unwrapErr(ok(42))).toThrow('Expected a failed result.');
  });
});
