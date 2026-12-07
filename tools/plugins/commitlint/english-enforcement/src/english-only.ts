// Rule commitlint 'english-only' chạy english-validator trên toàn bộ message
// (header + body + footer, không exempt code block), bật blockEmoji để commit
// message không chứa emoji. Chỉ verdict BLOCK mới fail (error); REVIEW chỉ
// tồn tại trong API của thư viện, không bao giờ surface ở hook.

import { validateEnglishOnly } from '../../../../../libs/foundation/quality/english-validator/index';

// Phần `parsed` của commitlint mà rule dùng; body/footer có thể null.
export interface ParsedCommit {
  header?: string | null;
  body?: string | null;
  footer?: string | null;
}

export type EnglishOnlyResult = [true] | [false, string];

/**
 * Commitlint rule: chỉ BLOCK của english-validator mới fail, REVIEW/ALLOW
 * luôn thông qua.
 * @returns Tuple `[valid, message]` theo contract rule của commitlint.
 */
export function englishOnlyRule(
  parsed: ParsedCommit,
  _when?: string,
  _value?: unknown,
): EnglishOnlyResult {
  const text = [parsed.header, parsed.body, parsed.footer]
    .filter(Boolean)
    .join('\n');
  const { verdict, findings } = validateEnglishOnly(text, {
    blockEmoji: true,
  });

  if (verdict !== 'BLOCK') {
    return [true];
  }

  const details = findings.map((finding) => finding.detail).join(' ');
  return [
    false,
    `Commit message is not English-only. ${details} Do not work around this rule by removing accents or writing Vietnamese without diacritics; rewrite the entire commit message in English.`,
  ];
}
