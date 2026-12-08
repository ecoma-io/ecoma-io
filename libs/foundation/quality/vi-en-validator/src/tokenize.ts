import { VIETNAMESE_EXCLUSIVE_LETTERS } from './characters';

const TOKEN_SEPARATOR = /[^\p{L}\p{N}\p{M}]+/u;
const SCORABLE_KEY = /^[a-z]{3,20}$/;
const HAS_LETTER = /\p{L}/u;
const COMBINING_MARK = /\p{M}/u;
const STRIP_MARKS = /\p{M}/gu;
const LEADING_MARKS = /^[\p{M}]+/u;
const STROKE_D = /đ/g;

export interface ScoredToken {
  key: string;
  hadMarks: boolean;
  isVietnamese: boolean;
}

export function tokenize(text: string): ScoredToken[] {
  const tokens: ScoredToken[] = [];
  for (const raw of text.toLowerCase().split(TOKEN_SEPARATOR)) {
    if (!HAS_LETTER.test(raw)) continue;
    const decomposed = raw.normalize('NFD');
    const key = decomposed.replace(STRIP_MARKS, '').replace(STROKE_D, 'd');
    if (!SCORABLE_KEY.test(key)) continue;
    tokens.push({
      key,
      hadMarks: COMBINING_MARK.test(decomposed.replace(LEADING_MARKS, '')),
      isVietnamese: VIETNAMESE_EXCLUSIVE_LETTERS.test(raw.normalize('NFC')),
    });
  }
  return tokens;
}
