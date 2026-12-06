// Rule commitlint 'ascii-only-header': title (header) phải ASCII thuần 100%.
// Title là chuỗi máy-parse (changelog, git log --oneline, release notes) nên
// siết chặt hơn body. Đây là chính sách CHARSET của repo: english-validator
// chỉ quản ngôn ngữ nên bỏ qua hoàn toàn dấu câu/ký hiệu/emoji (body chấp
// nhận), còn rule này chặn mọi ký tự non-ASCII ở title. Dấu cấu trúc
// conventional commits ( ) : ! đều là ASCII (<128) nên không bao giờ bị chặn.
// Dữ liệu eval trên 312 commit thật: 100% subject đã là ASCII thuần nên rule
// này không gây FP trong thực tế.

import type { ParsedCommit } from './english-only';

export type AsciiHeaderResult = [true] | [false, string];

export function asciiHeaderRule(parsed: ParsedCommit): AsciiHeaderResult {
  const header = parsed.header ?? '';
  const bad = /[^\p{ASCII}]/u.exec(header)?.[0];

  if (bad === undefined) {
    return [true];
  }

  const codePoint = (bad.codePointAt(0) ?? 0)
    .toString(16)
    .toUpperCase()
    .padStart(4, '0');
  return [
    false,
    `Commit title must be plain ASCII: non-ASCII character '${bad}' (U+${codePoint}). Rewrite the title without Unicode punctuation, accents or emoji.`,
  ];
}
