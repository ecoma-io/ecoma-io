// Phân loại ký tự non-ASCII theo tín hiệu NGÔN NGỮ. Thư viện chỉ là english
// validator: chỉ chữ cái/dấu mang ngôn ngữ (\p{L}, \p{M}) và ký tự vô hình
// (\p{Cf} - bảo mật Trojan Source) tạo finding. Dấu câu/ký hiệu là neutral -
// chính sách charset của chúng là việc của consumer, không phải của thư viện.
// Emoji (pictograph, VS16, ZWJ, keycap, skin tone, regional indicator) có
// option riêng ở tầng validator: neutral mặc định, BLOCK khi blockEmoji.

import type { Finding } from './types';

export const FORBIDDEN_SCRIPTS: ReadonlyArray<readonly [string, RegExp]> = [
  ['Han', /\p{Script=Han}/u],
  ['Hiragana', /\p{Script=Hiragana}/u],
  ['Katakana', /\p{Script=Katakana}/u],
  ['Hangul', /\p{Script=Hangul}/u],
  ['Cyrillic', /\p{Script=Cyrillic}/u],
  ['Arabic', /\p{Script=Arabic}/u],
  ['Thai', /\p{Script=Thai}/u],
  ['Devanagari', /\p{Script=Devanagari}/u],
  ['Hebrew', /\p{Script=Hebrew}/u],
  ['Greek', /\p{Script=Greek}/u],
];

// Ký tự Latin chỉ tiếng Việt mới dùng: ă ơ ư đ và các nguyên âm mang dấu
// thanh đặc trưng (U+1EA0-U+1EF9, phần lớn là tổ hợp chỉ có trong tiếng Việt).
const VIETNAMESE_CHARACTERS = /[ĂăƠơƯưĐđẠ-ỹ]/;

// Dải Latin có dấu dùng chung nhiều ngôn ngữ (é è ç ü ä ö â ê î ô ...).
const ACCENTED_LATIN = /[À-ÿĀ-ɏ]/;

function toCodePointLabel(char: string): string {
  return `U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`;
}

export function isNonAscii(text: string): boolean {
  return /[^\p{ASCII}]/u.test(text);
}

// Ký tự vô hình/bidi: không hiển thị nhưng có thể đổi hướng render hoặc giấu
// payload - rủi ro Trojan Source (CVE-2021-42574). Đây là ngoại lệ bảo mật,
// không phải chính sách charset.
export function isInvisible(char: string): boolean {
  return /\p{Cf}/u.test(char);
}

// Chữ cái và combining mark là thứ duy nhất mang tín hiệu ngôn ngữ; mọi ký
// tự khác (dấu câu \p{P}, ký hiệu \p{S}, số \p{N}) được bỏ qua hoàn toàn.
export function isLanguageCharacter(char: string): boolean {
  return /\p{L}|\p{M}/u.test(char);
}

export function formatFinding(char: string): Finding {
  return {
    layer: 'format',
    token: char,
    detail: `Invisible or bidirectional control character ${toCodePointLabel(char)}. Remove it - it can hide or reorder text (Trojan Source).`,
  };
}

const EMOJI_CHARACTERS =
  /\p{Extended_Pictographic}|\u{200D}|\u{FE0E}|\u{FE0F}|\u{20E3}|[\u{1F1E6}-\u{1F1FF}]|[\u{1F3FB}-\u{1F3FF}]/u;

export function isEmojiCharacter(char: string): boolean {
  return EMOJI_CHARACTERS.test(char);
}

export function formatEmojiFinding(char: string): Finding {
  return {
    layer: 'emoji',
    token: char,
    detail: `Emoji character '${char}' (${toCodePointLabel(char)}). Remove it - emoji is not allowed in this text.`,
  };
}

export function classifyNonAscii(char: string): Finding {
  // Combining mark: ký tự tổ hợp dạng decomposed (NFD) của mọi ngôn ngữ có dấu.
  // \p{M} bao trùm cả các block marks ngoài U+0300-U+036F (U+1DC0, U+2DEF...)
  // mà dải literal bỏ sót.
  if (/^\p{M}$/u.test(char)) {
    return {
      layer: 'diacritic',
      token: char,
      detail: `Combining diacritic mark ${toCodePointLabel(char)}. Text must be written in English.`,
    };
  }
  if (VIETNAMESE_CHARACTERS.test(char)) {
    return {
      layer: 'diacritic',
      token: char,
      detail: `Vietnamese diacritic character '${char}' (${toCodePointLabel(char)}). Text must be written in English.`,
    };
  }
  for (const [name, pattern] of FORBIDDEN_SCRIPTS) {
    if (pattern.test(char)) {
      return {
        layer: 'script',
        token: char,
        detail: `Forbidden script "${name}" (character '${char}'). Text must be written in English.`,
      };
    }
  }
  if (ACCENTED_LATIN.test(char)) {
    return {
      layer: 'diacritic',
      token: char,
      detail: `Accented Latin character '${char}' (${toCodePointLabel(char)}). Text must be written in English.`,
    };
  }
  // Chỉ chữ cái của văn tự chưa liệt kê rơi vào đây (isLanguageCharacter đã
  // lọc ký tự không phải chữ/mark trước khi gọi).
  return {
    layer: 'script',
    token: char,
    detail: `Non-English letter '${char}' (${toCodePointLabel(char)}). Text must be written in English.`,
  };
}
