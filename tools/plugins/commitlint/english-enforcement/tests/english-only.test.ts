import { describe, expect, it } from 'vitest';

import { validateEnglishOnly } from '../../../../../libs/foundation/quality/english-validator/index';
import { asciiHeaderRule } from '../src/ascii-header';
import { englishOnlyRule } from '../src/english-only';

describe('ascii-only-header rule', () => {
  it('rejects an em-dash in the title even though the body allows it', () => {
    const [valid, message] = asciiHeaderRule({
      header: 'feat: deliver M1 workflows — phase one',
      body: 'ADR-0031 §4 — the producer’s sealed envelope…',
    });

    expect(valid).toBe(false);
    expect(message).toContain('U+2014');
  });

  it('allows prose punctuation in the body (library policy)', () => {
    const [valid] = englishOnlyRule({
      header: 'docs: scope notes',
      body: 'ADR-0031 §4 — the producer’s “sealed” envelope…',
    });

    expect(valid).toBe(true);
  });

  it('rejects any non-ASCII character in the title', () => {
    expect(asciiHeaderRule({ header: 'fix: café flow' })[0]).toBe(false);
    expect(asciiHeaderRule({ header: 'feat: add login 🎉' })[0]).toBe(false);
  });

  it('reports the exact zero-padded code point for a sub-U+1000 character', () => {
    const [valid, message] = asciiHeaderRule({ header: 'fix: café flow' });

    expect(valid).toBe(false);
    expect(message).toContain('(U+00E9)');
  });

  it('passes non-ASCII characters appearing only in the footer', () => {
    const [valid] = asciiHeaderRule({
      header: 'fix: handle retry storm',
      footer: 'Closes #123 — café',
    });

    expect(valid).toBe(true);
  });

  it('passes a plain ASCII title', () => {
    expect(asciiHeaderRule({ header: 'fix: handle retry storm' })[0]).toBe(
      true,
    );
    expect(asciiHeaderRule({})[0]).toBe(true);
  });
});

describe('english-only rule', () => {
  it('rejects a Vietnamese telex-less header', () => {
    const [valid, message] = englishOnlyRule({
      header: 'Cap nhat authentication flow',
    });

    expect(valid).toBe(false);
    expect(message).toMatch(/English/);
  });

  it('rejects a body with Vietnamese diacritics', () => {
    const [valid] = englishOnlyRule({
      header: 'Fix authentication flow',
      body: 'Cập nhật luồng xác thực',
    });

    expect(valid).toBe(false);
  });

  it('blocks an emoji in the body (blockEmoji is enforced on commit messages)', () => {
    const [valid, message] = englishOnlyRule({
      header: 'feat: add login',
      body: 'ship it 🎉',
    });

    expect(valid).toBe(false);
    expect(message).toContain('Emoji');
    expect(englishOnlyRule({ header: 'fix: x', body: 'pair 👩‍💻' })[0]).toBe(
      false,
    );
  });

  it('accepts a fully English commit message', () => {
    const [valid] = englishOnlyRule({
      header: 'Fix authentication flow',
      body: 'Retry transient token refresh failures before surfacing the error to the user.',
      footer: 'Closes #123',
    });

    expect(valid).toBe(true);
  });

  it('passes a REVIEW verdict without failing', () => {
    expect(validateEnglishOnly('update tai lieu').verdict).toBe('REVIEW');

    const [valid] = englishOnlyRule({ header: 'update tai lieu' });

    expect(valid).toBe(true);
  });

  it('handles a header-only message', () => {
    const [valid] = englishOnlyRule({ header: 'Fix flaky retry logic' });

    expect(valid).toBe(true);
  });
});
