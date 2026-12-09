import { describe, expect, it } from 'vitest';

import { CANONICAL_CSP, escapeHtmlAttr, escapeHtmlText } from './html';

describe('escapeHtmlText', () => {
  it('escapes ampersands and opening angle brackets', () => {
    expect(escapeHtmlText('a & b < c')).toBe('a &amp; b &lt; c');
  });

  it('leaves quotes and closing angle brackets untouched', () => {
    expect(escapeHtmlText('x > "y" \'z\'')).toBe('x > "y" \'z\'');
  });
});

describe('escapeHtmlAttr', () => {
  it('escapes quotes on top of text escaping', () => {
    expect(escapeHtmlAttr('a"b\'c&d<e')).toBe('a&quot;b&#39;c&amp;d&lt;e');
  });
});

describe('CANONICAL_CSP', () => {
  it('matches the contract directive order verbatim', () => {
    expect(CANONICAL_CSP).toBe(
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'",
    );
  });
});
