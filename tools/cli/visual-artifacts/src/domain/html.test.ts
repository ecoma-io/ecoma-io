import { describe, expect, it } from 'vitest';

import {
  CANONICAL_CSP,
  citationAnchorHtml,
  escapeHtmlAttr,
  escapeHtmlText,
  isHttpUrl,
} from './html';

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

describe('isHttpUrl', () => {
  it('accepts http and https URLs without whitespace', () => {
    expect(isHttpUrl('https://example.test/a?b=1')).toBe(true);
    expect(isHttpUrl('http://example.test/')).toBe(true);
  });

  it('rejects non-http schemes, protocol-relative and spaced values', () => {
    expect(isHttpUrl('ftp://example.test/')).toBe(false);
    expect(isHttpUrl('//example.test/')).toBe(false);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('https://example.test/a b')).toBe(false);
  });
});

describe('citationAnchorHtml', () => {
  it('emits a guarded anchor for url-kind http refs', () => {
    expect(citationAnchorHtml('url', 'https://example.test/a"b')).toBe(
      '<a class="va-cite-link" href="https://example.test/a&quot;b" target="_blank" rel="noopener noreferrer">https://example.test/a"b</a>',
    );
  });

  it('emits a plain code element for non-url kinds and non-http refs', () => {
    expect(citationAnchorHtml('file', 'https://example.test/a')).toBe(
      '<code>https://example.test/a</code>',
    );
    expect(citationAnchorHtml('url', 'src/ingest.go')).toBe(
      '<code>src/ingest.go</code>',
    );
  });
});
