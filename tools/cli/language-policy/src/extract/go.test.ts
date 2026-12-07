import { describe, expect, it } from 'vitest';

import { decodeGoEscapes, extractGoComments, extractGoStrings } from './go';

describe('decodeGoEscapes', () => {
  it('decodes the single-character escapes', () => {
    expect(decodeGoEscapes('a\\nb\\tc\\\\d\\"e')).toBe('a\nb\tc\\d"e');
    expect(decodeGoEscapes('\\a\\b\\f\\v\\r')).toBe('\x07\b\f\v\r');
  });

  it('decodes hex, unicode and octal escapes including hidden diacritics', () => {
    expect(decodeGoEscapes('\\x41')).toBe('A');
    expect(decodeGoEscapes('Ti\\u1ebfng')).toBe('Tiếng');
    expect(decodeGoEscapes('\\U0001F600')).toBe('😀');
    expect(decodeGoEscapes('\\101')).toBe('A');
  });

  it('returns null for invalid escapes so the caller keeps the raw text', () => {
    expect(decodeGoEscapes('a\\qb')).toBeNull();
    expect(decodeGoEscapes('\\x4')).toBeNull();
    expect(decodeGoEscapes('\\xzz')).toBeNull();
    expect(decodeGoEscapes('\\u12')).toBeNull();
    expect(decodeGoEscapes('\\ud800')).toBeNull();
    expect(decodeGoEscapes('\\U00110000')).toBeNull();
    expect(decodeGoEscapes('trailing\\')).toBeNull();
  });
});

describe('extractGoStrings', () => {
  it('extracts interpreted strings decoded from escapes with 1-based positions', () => {
    const strings = extractGoStrings(
      'var a = "Ti\\u1ebfng Vi\\u1ec7t";\nvar b = "English";\n',
    );
    expect(strings[0]).toMatchObject({
      text: 'Tiếng Việt',
      line: 1,
      column: 10,
    });
    expect(strings[1]).toMatchObject({ text: 'English', line: 2, column: 10 });
  });

  it('extracts raw string literals verbatim including newlines', () => {
    const strings = extractGoStrings(
      'var s = `Nội dung\ndang duoc xay dung`;\n',
    );
    expect(strings).toHaveLength(1);
    expect(strings[0]).toMatchObject({
      text: 'Nội dung\ndang duoc xay dung',
      line: 1,
      column: 10,
    });
  });

  it('keeps the raw text when an interpreted literal has an invalid escape', () => {
    const strings = extractGoStrings('var s = "a\\qb";\n');
    expect(strings).toHaveLength(1);
    expect(strings[0]?.text).toBe('a\\qb');
  });

  it('skips rune literals and comments entirely', () => {
    const source = [
      '// Nội dung bình luận tiếng Việt không được trích xuất',
      'var s = "English text"',
      "var r = 'ế'",
      '',
    ].join('\n');
    const strings = extractGoStrings(source);
    expect(strings).toHaveLength(1);
    expect(strings[0]?.text).toBe('English text');
  });
});

describe('extractGoComments', () => {
  it('extracts line and block comments with markers stripped', () => {
    const content =
      'package a\n\n// dòng comment\nvar x = 1\n\n/* khối\ncomment */\nvar y = "// string";';
    const comments = extractGoComments(content);
    expect(comments.map((c) => c.text)).toEqual([
      ' dòng comment',
      ' khối\ncomment ',
    ]);
    expect(comments[0]).toMatchObject({ line: 3, column: 3 });
  });
});
