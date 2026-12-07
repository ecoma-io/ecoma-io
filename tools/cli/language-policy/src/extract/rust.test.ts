import { describe, expect, it } from 'vitest';

import {
  decodeRustEscapes,
  extractRustComments,
  extractRustStrings,
} from './rust';

describe('decodeRustEscapes', () => {
  it('decodes the single-character escapes', () => {
    expect(decodeRustEscapes('a\\nb\\tc\\\\d\\"e\\\'f\\0')).toBe(
      'a\nb\tc\\d"e\'f\0',
    );
  });

  it('decodes hex and unicode escapes including hidden diacritics', () => {
    expect(decodeRustEscapes('\\x41')).toBe('A');
    expect(decodeRustEscapes('Ti\\u{1ebf}')).toBe('Tiế');
    expect(decodeRustEscapes('\\u{1_f9ff}')).toBe('🧿');
    expect(decodeRustEscapes('\\u{10FFFF}')).toBe('􏿿');
  });

  it('skips the rest of the line after a continuation backslash', () => {
    expect(decodeRustEscapes('a\\\n   b')).toBe('ab');
  });

  it('returns null for invalid escapes so the caller keeps the raw text', () => {
    expect(decodeRustEscapes('a\\qb')).toBeNull();
    expect(decodeRustEscapes('\\x80')).toBeNull();
    expect(decodeRustEscapes('\\x4')).toBeNull();
    expect(decodeRustEscapes('\\u{}')).toBeNull();
    expect(decodeRustEscapes('\\u{D800}')).toBeNull();
    expect(decodeRustEscapes('\\u{110000}')).toBeNull();
    expect(decodeRustEscapes('\\u{1234567}')).toBeNull();
  });
});

describe('extractRustStrings', () => {
  it('extracts string literals decoded from escapes with 1-based positions', () => {
    const strings = extractRustStrings(
      'let a = "Ti\\u{1ebf}ng Vi\\u{1ec7}t";\nlet b = "English";\n',
    );
    expect(strings[0]).toMatchObject({
      text: 'Tiếng Việt',
      line: 1,
      column: 10,
    });
    expect(strings[1]).toMatchObject({ text: 'English', line: 2, column: 10 });
  });

  it('extracts raw string literals verbatim for both hash forms', () => {
    const strings = extractRustStrings(
      'let a = r"Nội dung thô";\nlet b = r#"Raw "Dữ liệu" here"#;\n',
    );
    expect(strings).toHaveLength(2);
    expect(strings[0]).toMatchObject({
      text: 'Nội dung thô',
      line: 1,
      column: 11,
    });
    expect(strings[1]).toMatchObject({
      text: 'Raw "Dữ liệu" here',
      line: 2,
      column: 12,
    });
  });

  it('extracts byte string content as-is without escape decoding', () => {
    const strings = extractRustStrings('let a = b"bytes \\u{1ebf} kept";\n');
    expect(strings).toHaveLength(1);
    expect(strings[0]?.text).toBe('bytes \\u{1ebf} kept');
  });

  it('skips char literals and comments entirely', () => {
    const source = [
      '// Nội dung bình luận tiếng Việt không được trích xuất',
      'let s = "English text";',
      "let c = 'ế';",
      '',
    ].join('\n');
    const strings = extractRustStrings(source);
    expect(strings).toHaveLength(1);
    expect(strings[0]?.text).toBe('English text');
  });
});

describe('extractRustComments', () => {
  it('extracts line, doc and block comments with markers stripped', () => {
    const content =
      '/// doc ngoài\nmod a {\n    //! nội bộ\n    // thường\n}\n/* khối */';
    const comments = extractRustComments(content);
    expect(comments.map((c) => c.text)).toEqual([
      '/ doc ngoài',
      '! nội bộ',
      ' thường',
      ' khối ',
    ]);
  });
});
