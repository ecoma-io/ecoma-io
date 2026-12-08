import { FORBIDDEN_SCRIPTS } from '../../english-validator/index';
import type { Finding } from './types';

const VIETNAMESE_LETTERS = /[ăâđêôơưĩũ\u{1EA0}-\u{1EF9}]/u;
export const VIETNAMESE_EXCLUSIVE_LETTERS = /[ăđơưĩũ\u{1EA0}-\u{1EF9}]/u;
const FOREIGN_LATIN1_LETTERS = /[ßæåðøþ]/u;
const LATIN_EXTENDED_RANGE = /[\u{0100}-\u{024F}]/u;
const SHARED_ACCENTED_LETTERS = /[à-ý]/u;
const COMBINING_MARK = /^\p{M}$/u;
const INVISIBLE = /^\p{Cf}$/u;
const LETTER = /\p{L}/u;
const ZWJ = '\u{200D}';
const EMOJI_CHARACTERS =
  /\p{Extended_Pictographic}|\u{200D}|\u{FE0E}|\u{FE0F}|\u{20E3}|[\u{1F1E6}-\u{1F1FF}]|[\u{1F3FB}-\u{1F3FF}]/u;
const EMOJI_PICTOGRAPHIC = /\p{Extended_Pictographic}/u;

function toCodePointLabel(char: string): string {
  return `U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`;
}

function scriptFinding(char: string, name: string): Finding {
  return {
    layer: 'script',
    token: char,
    detail: `Script "${name}" (character '${char}') is neither Vietnamese nor English. Rewrite the text in Vietnamese or English.`,
  };
}

function letterFinding(char: string): Finding {
  return {
    layer: 'letter',
    token: char,
    detail: `Letter '${char}' (${toCodePointLabel(char)}) is outside the Vietnamese and English alphabets. Rewrite the text in Vietnamese or English.`,
  };
}

function formatFinding(char: string): Finding {
  return {
    layer: 'format',
    token: char,
    detail: `Invisible or bidirectional control character ${toCodePointLabel(char)}. Remove it - it can hide or reorder text (Trojan Source).`,
  };
}

function classifyCharacter(
  char: string,
  blockEmoji: boolean,
  prev: string,
  next: string,
): Finding | null {
  if (blockEmoji && EMOJI_CHARACTERS.test(char)) {
    return {
      layer: 'emoji',
      token: char,
      detail: `Emoji character '${char}' (${toCodePointLabel(char)}). Remove it - emoji is not allowed in this text.`,
    };
  }
  if (COMBINING_MARK.test(char)) return null;
  if (INVISIBLE.test(char)) {
    if (
      char === ZWJ &&
      EMOJI_PICTOGRAPHIC.test(prev) &&
      EMOJI_PICTOGRAPHIC.test(next)
    ) {
      return null;
    }
    return formatFinding(char);
  }
  for (const [name, pattern] of FORBIDDEN_SCRIPTS) {
    if (pattern.test(char)) return scriptFinding(char, name);
  }
  const lower = char.toLowerCase();
  if (VIETNAMESE_LETTERS.test(lower)) return null;
  if (FOREIGN_LATIN1_LETTERS.test(lower) || LATIN_EXTENDED_RANGE.test(lower)) {
    return letterFinding(char);
  }
  if (SHARED_ACCENTED_LETTERS.test(lower)) return null;
  if (LETTER.test(char)) return letterFinding(char);
  return null;
}

const TRANSPARENT_EMOJI_MODIFIER = /[\u{FE0E}\u{FE0F}]|[\u{1F3FB}-\u{1F3FF}]/u;

function emojiNeighbors(chars: string[], i: number): [string, string] {
  let prev = i - 1;
  while (prev >= 0 && TRANSPARENT_EMOJI_MODIFIER.test(chars[prev] ?? '')) {
    prev -= 1;
  }
  let next = i + 1;
  while (
    next < chars.length &&
    TRANSPARENT_EMOJI_MODIFIER.test(chars[next] ?? '')
  ) {
    next += 1;
  }
  return [chars[prev] ?? '', chars[next] ?? ''];
}

export function classifyCharacters(
  text: string,
  blockEmoji = false,
): Finding[] {
  if (!/[^\p{ASCII}]/u.test(text)) return [];
  const seen = new Set<string>();
  const findings: Finding[] = [];
  const seenFindings = new Set<string>();
  const chars = Array.from(text);
  for (const [i, char] of chars.entries()) {
    const codePoint = char.codePointAt(0);
    if (codePoint === undefined || codePoint < 0x80) {
      continue;
    }
    if (char !== ZWJ && seen.has(char)) {
      continue;
    }
    seen.add(char);
    const [prev, next] = emojiNeighbors(chars, i);
    const finding = classifyCharacter(char, blockEmoji, prev, next);
    if (finding && !seenFindings.has(finding.token ?? finding.detail)) {
      seenFindings.add(finding.token ?? finding.detail);
      findings.push(finding);
    }
  }
  return findings;
}
