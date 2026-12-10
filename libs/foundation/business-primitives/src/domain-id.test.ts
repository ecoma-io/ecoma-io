import { describe, expect, it } from 'vitest';
import { domainId, parseDomainId } from './domain-id.ts';

describe('domainId', () => {
  it('namespaces the raw value with the domain name', () => {
    expect(domainId('otp-challenge', '018f')).toBe('otp-challenge:018f');
  });

  it('keeps separators inside the raw value', () => {
    expect(domainId('otp-challenge', 'a:b:c')).toBe('otp-challenge:a:b:c');
  });

  it('rejects a name that is not kebab-case', () => {
    expect(() => domainId('OtpChallenge', 'x')).toThrow(TypeError);
  });

  it('rejects an empty raw value', () => {
    expect(() => domainId('otp-challenge', '   ')).toThrow(TypeError);
  });
});

describe('parseDomainId', () => {
  it('accepts a value carrying the expected name prefix', () => {
    expect(parseDomainId('otp-challenge', 'otp-challenge:018f')).toBe(
      'otp-challenge:018f',
    );
  });

  it('rejects a missing or different prefix', () => {
    expect(parseDomainId('otp-challenge', '018f')).toBeUndefined();
    expect(parseDomainId('otp-challenge', 'session:018f')).toBeUndefined();
    expect(parseDomainId('otp-challenge', 'otp-challenge:  ')).toBeUndefined();
  });
});
