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

export function validateViEn(text: string): Result {
  const charFindings = classifyCharacters(text);
  if (charFindings.length > 0) {
    return { verdict: 'BLOCK', findings: charFindings };
  }

  const strongHits: ForeignHit[] = [];
  const weakByLanguage = new Map<LatinLanguageCode, string[]>();
  const unknownAccented = new Set<string>();
  let hasVietnameseEvidence = false;

  for (const { key, hadMarks } of tokenize(text)) {
    if (VIETNAMESE_STRONG.has(key) || VIETNAMESE_WEAK.has(key)) {
      hasVietnameseEvidence = true;
      continue;
    }
    const strongLanguage = LATIN_STRONG.get(key);
    if (strongLanguage) {
      strongHits.push({ token: key, language: strongLanguage });
      continue;
    }
    const weakLanguage = LATIN_WEAK.get(key);
    if (weakLanguage) {
      const tokens = weakByLanguage.get(weakLanguage) ?? [];
      tokens.push(key);
      weakByLanguage.set(weakLanguage, tokens);
    } else if (hadMarks) {
      unknownAccented.add(key);
    }
  }

  if (strongHits.length > 0) {
    return { verdict: 'BLOCK', findings: strongHits.map(strongFinding) };
  }

  const reviewFindings: Finding[] = [];
  for (const [language, tokens] of weakByLanguage) {
    if (tokens.length >= WEAK_REVIEW_THRESHOLD) {
      reviewFindings.push(weakFinding(language, tokens));
    }
  }
  if (
    reviewFindings.length === 0 &&
    unknownAccented.size >= UNKNOWN_REVIEW_THRESHOLD &&
    !hasVietnameseEvidence
  ) {
    reviewFindings.push(unknownAccentedFinding(unknownAccented));
  }
  if (reviewFindings.length > 0) {
    return { verdict: 'REVIEW', findings: reviewFindings };
  }

  return { verdict: 'ALLOW', findings: [] };
}
