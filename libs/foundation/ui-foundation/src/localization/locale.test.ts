import { describe, expect, it } from 'vitest';
import { resolveTextDirection } from './locale';

describe('resolveTextDirection', () => {
  it('resolves rtl for arabic locales', () => {
    expect(resolveTextDirection('ar')).toBe('rtl');
    expect(resolveTextDirection('ar-EG')).toBe('rtl');
  });

  it('resolves rtl for hebrew and persian locales', () => {
    expect(resolveTextDirection('he')).toBe('rtl');
    expect(resolveTextDirection('fa')).toBe('rtl');
    expect(resolveTextDirection('ur-PK')).toBe('rtl');
  });

  it('is case and separator insensitive', () => {
    expect(resolveTextDirection('AR')).toBe('rtl');
    expect(resolveTextDirection('he_IL')).toBe('rtl');
  });

  it('resolves ltr for latin and vietnamese locales', () => {
    expect(resolveTextDirection('en')).toBe('ltr');
    expect(resolveTextDirection('en-US')).toBe('ltr');
    expect(resolveTextDirection('vi')).toBe('ltr');
  });

  it('resolves ltr for unknown locales', () => {
    expect(resolveTextDirection('zz')).toBe('ltr');
  });
});
