import {
  classifyNonAscii,
  formatEmojiFinding,
  formatFinding,
  isEmojiCharacter,
  isLanguageCharacter,
  isInvisible,
  isNonAscii,
} from './non-ascii';
import { tokenize } from './tokenize';
import {
  LATIN_LANGUAGE_NAMES,
  LATIN_STRONG,
  LATIN_WEAK,
  type LatinLanguageCode,
} from './words/latin';
import { VIETNAMESE_STRONG, VIETNAMESE_WEAK } from './words/vietnamese';
import type { Finding, Result, Verdict } from './types';

// Pipeline chính của english-validator.
// Tầng 1: ký tự non-ASCII MANG NGÔN NGỮ (chữ/dấu của văn tự khác, chữ Latin
//         có dấu) -> BLOCK, cùng ký tự vô hình/bidi (ngoại lệ bảo mật).
//         Dấu câu/ký hiệu là neutral vì charset policy là việc của consumer
//         (commitlint plugin), không phải của thư viện. Emoji (kể cả VS16,
//         ZWJ, keycap từng bị tầng \p{M}/\p{Cf} false-BLOCK) neutral mặc
//         định, BLOCK khi consumer bật blockEmoji.
// Tầng 2: tokenize + tra wordlist; token không nằm trong wordlist là neutral.
// Tầng 3: scoring, một từ STRONG là đủ BLOCK; chỉ từ WEAK thì gom theo
//         ngôn ngữ, >=2 từ cùng ngôn ngữ -> REVIEW, còn lại ALLOW.

const WEAK_REVIEW_THRESHOLD = 2;

interface StrongHit {
  token: string;
  language: string;
}

interface WeakHit {
  token: string;
  language: string;
}

function languageName(code: string): string {
  return code in LATIN_LANGUAGE_NAMES
    ? LATIN_LANGUAGE_NAMES[code as LatinLanguageCode]
    : code;
}

function strongFinding(hit: StrongHit): Finding {
  const source =
    hit.language === 'vi'
      ? 'Vietnamese word (written without diacritics)'
      : `${languageName(hit.language)} word`;
  return {
    layer: 'word',
    token: hit.token,
    language: hit.language,
    detail: `Non-English ${source} "${hit.token}". Rewrite the text in English.`,
  };
}

export interface ValidateEnglishOnlyOptions {
  /** BLOCK mọi ký tự emoji khi true; mặc định emoji là neutral. */
  blockEmoji?: boolean;
}

export function validateEnglishOnly(
  text: string,
  options: ValidateEnglishOnlyOptions = {},
): Result {
  const { blockEmoji = false } = options;
  if (isNonAscii(text)) {
    const seen = new Set<string>();
    const findings: Finding[] = [];
    for (const char of text) {
      const codePoint = char.codePointAt(0);
      if (codePoint === undefined || codePoint < 0x80 || seen.has(char)) {
        continue;
      }
      // Tầng 1: ký tự mang ngôn ngữ. Gom tất cả ký tự vi phạm (để trùng lặp)
      // thay vì dừng ở ký tự đầu, giúp người viết thấy toàn bộ chỗ cần sửa.
      // Chữ/mark (tín hiệu ngôn ngữ), ký tự vô hình (bảo mật) và emoji (khi
      // blockEmoji) tạo finding; dấu câu/ký hiệu/emoji (mặc định) bỏ qua.
      // Nhánh emoji đứng trước \p{Cf} để ZWJ không bị tính là vô hình.
      if (isEmojiCharacter(char)) {
        seen.add(char);
        if (blockEmoji) {
          findings.push(formatEmojiFinding(char));
        }
      } else if (isInvisible(char)) {
        seen.add(char);
        findings.push(formatFinding(char));
      } else if (isLanguageCharacter(char)) {
        seen.add(char);
        findings.push(classifyNonAscii(char));
      }
    }
    // Chỉ BLOCK khi còn ký tự vi phạm thật; nếu toàn bộ non-ASCII là ký tự
    // neutral thì rơi xuống tầng word scoring như text ASCII thuần.
    if (findings.length > 0) {
      return { verdict: 'BLOCK', findings };
    }
  }

  const strongHits: StrongHit[] = [];
  const weakHits: WeakHit[] = [];
  for (const token of tokenize(text)) {
    if (VIETNAMESE_STRONG.has(token)) {
      strongHits.push({ token, language: 'vi' });
    } else {
      const latin = LATIN_STRONG.get(token);
      if (latin) {
        strongHits.push({ token, language: latin });
      } else if (VIETNAMESE_WEAK.has(token)) {
        weakHits.push({ token, language: 'vi' });
      } else {
        const latin = LATIN_WEAK.get(token);
        if (latin) weakHits.push({ token, language: latin });
      }
    }
  }

  if (strongHits.length > 0) {
    return { verdict: 'BLOCK', findings: strongHits.map(strongFinding) };
  }

  const weakByLanguage = new Map<string, Set<string>>();
  for (const hit of weakHits) {
    const tokens = weakByLanguage.get(hit.language) ?? new Set<string>();
    tokens.add(hit.token);
    weakByLanguage.set(hit.language, tokens);
  }
  const reviewFindings: Finding[] = [];
  for (const [language, tokens] of weakByLanguage) {
    if (tokens.size >= WEAK_REVIEW_THRESHOLD) {
      reviewFindings.push({
        layer: 'word',
        language,
        detail: `Suspected ${languageName(language)} words: ${[...tokens]
          .map((token) => `"${token}"`)
          .join(', ')}. Confirm the text is English.`,
      });
    }
  }
  if (reviewFindings.length > 0) {
    return { verdict: 'REVIEW', findings: reviewFindings };
  }

  const verdict: Verdict = 'ALLOW';
  return { verdict, findings: [] };
}
