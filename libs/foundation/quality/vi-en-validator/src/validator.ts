import {
  LATIN_LANGUAGE_NAMES,
  LATIN_STRONG,
  LATIN_WEAK,
  VIETNAMESE_STRONG,
  VIETNAMESE_WEAK,
  type LatinLanguageCode,
} from '../../english-validator/index';
import { classifyCharacters } from './characters';
import { tokenize } from './tokenize';
import type { Finding, Result } from './types';

const WEAK_REVIEW_THRESHOLD = 2;
const UNKNOWN_REVIEW_THRESHOLD = 2;
const UNKNOWN_GUARD_MIN_VIETNAMESE = 2;
const RATIO_MIN_TOKENS = 5;

export interface ValidateViEnOptions {
  /** Chặn emoji ở tầng ký tự; mặc định emoji được chấp nhận. */
  blockEmoji?: boolean;
  /**
   * Tỷ lệ tiếng Việt tối thiểu theo phần trăm số từ, từ 0 đến 100.
   * Mặc định 0 - không đo tỷ lệ.
   */
  minVietnamesePercent?: number;
}

interface ForeignHit {
  token: string;
  language: LatinLanguageCode;
}

function languageName(code: LatinLanguageCode): string {
  return LATIN_LANGUAGE_NAMES[code];
}

function strongFinding(hit: ForeignHit): Finding {
  return {
    layer: 'word',
    token: hit.token,
    language: hit.language,
    detail: `${languageName(hit.language)} word "${hit.token}" is neither Vietnamese nor English. Rewrite the text in Vietnamese or English.`,
  };
}

function weakFinding(language: LatinLanguageCode, tokens: string[]): Finding {
  return {
    layer: 'word',
    language,
    detail: `Suspected ${languageName(language)} words: ${tokens
      .map((token) => `"${token}"`)
      .join(', ')}. Confirm the text is Vietnamese or English.`,
  };
}

function unknownAccentedFinding(tokens: Set<string>): Finding {
  return {
    layer: 'word',
    detail: `Unrecognized accented words: ${[...tokens]
      .map((token) => `"${token}"`)
      .join(', ')}. Confirm the text is Vietnamese or English.`,
  };
}

function vietnameseRatioFinding(
  vietnamese: number,
  total: number,
  minimum: number,
): Finding {
  const percent = Math.floor((vietnamese * 100) / total);
  return {
    layer: 'word',
    language: 'vi',
    detail: `Vietnamese content is ${percent}% (${vietnamese}/${total} words), below the required ${minimum}%. Write the text in Vietnamese, keeping English technical terms.`,
  };
}

export function validateViEn(
  text: string,
  options: ValidateViEnOptions = {},
): Result {
  const { blockEmoji = false, minVietnamesePercent = 0 } = options;
  if (
    !Number.isInteger(minVietnamesePercent) ||
    minVietnamesePercent < 0 ||
    minVietnamesePercent > 100
  ) {
    throw new RangeError(
      `minVietnamesePercent must be an integer from 0 to 100, got ${minVietnamesePercent}`,
    );
  }

  const charFindings = classifyCharacters(text, blockEmoji);
  if (charFindings.length > 0) {
    return { verdict: 'BLOCK', findings: charFindings };
  }

  const strongHits: ForeignHit[] = [];
  const weakByLanguage = new Map<LatinLanguageCode, Set<string>>();
  const unknownAccented = new Set<string>();
  let scorableTokens = 0;
  let vietnameseTokens = 0;

  for (const { key, hadMarks, isVietnamese } of tokenize(text)) {
    scorableTokens++;
    if (
      VIETNAMESE_STRONG.has(key) ||
      VIETNAMESE_WEAK.has(key) ||
      isVietnamese
    ) {
      vietnameseTokens++;
      continue;
    }
    const strongLanguage = LATIN_STRONG.get(key);
    if (strongLanguage) {
      strongHits.push({ token: key, language: strongLanguage });
      continue;
    }
    const weakLanguage = LATIN_WEAK.get(key);
    if (weakLanguage) {
      const tokens = weakByLanguage.get(weakLanguage) ?? new Set<string>();
      tokens.add(key);
      weakByLanguage.set(weakLanguage, tokens);
    } else if (hadMarks) {
      unknownAccented.add(key);
    }
  }

  if (strongHits.length > 0) {
    return { verdict: 'BLOCK', findings: strongHits.map(strongFinding) };
  }

  if (
    minVietnamesePercent > 0 &&
    scorableTokens >= RATIO_MIN_TOKENS &&
    vietnameseTokens * 100 < minVietnamesePercent * scorableTokens
  ) {
    return {
      verdict: 'BLOCK',
      findings: [
        vietnameseRatioFinding(
          vietnameseTokens,
          scorableTokens,
          minVietnamesePercent,
        ),
      ],
    };
  }

  const reviewFindings: Finding[] = [];
  for (const [language, tokens] of weakByLanguage) {
    if (tokens.size >= WEAK_REVIEW_THRESHOLD) {
      reviewFindings.push(weakFinding(language, [...tokens]));
    }
  }
  if (
    reviewFindings.length === 0 &&
    unknownAccented.size >= UNKNOWN_REVIEW_THRESHOLD &&
    vietnameseTokens < UNKNOWN_GUARD_MIN_VIETNAMESE
  ) {
    reviewFindings.push(unknownAccentedFinding(unknownAccented));
  }
  if (reviewFindings.length > 0) {
    return { verdict: 'REVIEW', findings: reviewFindings };
  }

  return { verdict: 'ALLOW', findings: [] };
}
