import { describe, expect, it } from 'vitest';

import { extractHashComments, extractJsoncComments } from './comments';

describe('extractHashComments', () => {
  it('extracts line-leading and whitespace-preceded comments with positions', () => {
    const content = '# đầu file\nkey: value # cuối dòng\nother = "x"';
    expect(extractHashComments(content)).toEqual([
      { text: ' đầu file', line: 1, column: 2, offset: 1 },
      { text: ' cuối dòng', line: 2, column: 13, offset: 23 },
    ]);
  });

  it('skips the shebang line but keeps later comments', () => {
    const content = '#!/usr/bin/env bash\n# thật';
    expect(extractHashComments(content)).toEqual([
      { text: ' thật', line: 2, column: 2, offset: 21 },
    ]);
  });

  it('ignores hash without preceding whitespace in dotenv values', () => {
    expect(extractHashComments('COLOR=#ff0000\nURL=https://a#frag')).toEqual(
      [],
    );
  });
});

describe('extractJsoncComments', () => {
  it('extracts line and block comments outside strings', () => {
    const content = '{\n  // đầu\n  "a": 1, /* giữa */\n  "b": 2\n}';
    const comments = extractJsoncComments(content);
    expect(comments.map((c) => c.text.trim())).toEqual(['đầu', 'giữa']);
    expect(comments[0]).toMatchObject({ line: 2, column: 5 });
    expect(comments[1]).toMatchObject({ line: 3, column: 13 });
  });

  it('keeps comment markers inside string values literal', () => {
    expect(
      extractJsoncComments('{"url": "https://a//b", "c": "/*x*/"}'),
    ).toEqual([]);
  });

  it('returns an unterminated block comment up to end of input', () => {
    const comments = extractJsoncComments('{"a": /* chưa đóng');
    expect(comments).toHaveLength(1);
    expect(comments[0]?.text).toContain('chưa đóng');
  });
});
