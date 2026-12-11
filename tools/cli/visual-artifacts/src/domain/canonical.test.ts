import { describe, expect, it } from 'vitest';

import {
  canonicalize,
  fingerprint,
  normalizeSourceText,
  serializeEmbeddedJson,
} from './canonical';

describe('canonicalize', () => {
  it('sorts object keys recursively without whitespace', () => {
    expect(canonicalize({ b: 1, a: { d: 2, c: [3, 1] } })).toBe(
      '{"a":{"c":[3,1],"d":2},"b":1}',
    );
  });

  it('keeps array order', () => {
    expect(canonicalize({ a: [2, 1] })).toBe('{"a":[2,1]}');
  });

  it('produces the same text regardless of construction order', () => {
    expect(canonicalize({ a: 1, b: 2 })).toBe(canonicalize({ b: 2, a: 1 }));
  });
});

describe('fingerprint', () => {
  it('formats as sha256 with 64 hex characters', () => {
    expect(fingerprint({ a: 1 })).toMatch(/^sha256:[0-9a-f]{64}$/u);
  });

  it('is stable for equal values built in different key orders', () => {
    expect(fingerprint({ a: 1, b: { x: 2, y: 3 } })).toBe(
      fingerprint({ b: { y: 3, x: 2 }, a: 1 }),
    );
  });

  it('differs for different values', () => {
    expect(fingerprint({ a: 1 })).not.toBe(fingerprint({ a: 2 }));
  });

  it('is stable across checkout platforms via CRLF, BOM and trailing-space normalization', () => {
    const windows = { title: 'Map\r\n', note: 'line one  \r\n\r\nline two' };
    const unix = { title: 'Map\n', note: 'line one\n\nline two' };
    const bomPrefix = {
      title: `\uFEFFMap`,
      note: String.fromCharCode(0xfeff) + 'line one\n\nline two',
    };
    expect(fingerprint(windows)).toBe(fingerprint(unix));
    expect(fingerprint(bomPrefix)).toBe(fingerprint(unix));
  });
});

describe('normalizeSourceText', () => {
  it('strips a BOM, normalizes line endings and trims trailing whitespace', () => {
    const windows = '\uFEFFTitle\r\nline one  \r\n\r\n\r\nline two\t';
    expect(normalizeSourceText(windows)).toBe('Title\nline one\n\nline two');
    expect(normalizeSourceText('plain')).toBe('plain');
  });
});

describe('serializeEmbeddedJson', () => {
  it('escapes every < so an embedded </script> cannot end the script element', () => {
    expect(serializeEmbeddedJson({ s: '</script>' })).toBe(
      '{"s":"\\u003c/script>"}',
    );
  });

  it('escapes < outside strings too', () => {
    expect(serializeEmbeddedJson({ a: 1 })).toBe('{"a":1}');
    expect(serializeEmbeddedJson('<')).toBe('"\\u003c"');
  });

  it('keeps line separators unescaped as raw text characters', () => {
    expect(serializeEmbeddedJson({ s: 'a b' })).toBe('{"s":"a b"}');
  });
});
