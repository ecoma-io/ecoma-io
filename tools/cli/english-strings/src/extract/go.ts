import type { ExtractedString } from './shared';
import Parser, { type SyntaxNode } from 'tree-sitter';
import Go from 'tree-sitter-go';

const SINGLE_ESCAPES = new Map<string, string>([
  ['a', '\x07'],
  ['b', '\b'],
  ['f', '\f'],
  ['n', '\n'],
  ['r', '\r'],
  ['t', '\t'],
  ['v', '\v'],
  ['\\', '\\'],
  ['"', '"'],
]);

const HEX_DIGITS = /^[0-9a-fA-F]$/;

function readHex(
  text: string,
  index: number,
  count: number,
): { value: number; end: number } | null {
  let value = 0;
  for (let i = index; i < index + count; i += 1) {
    const ch = text[i];
    if (ch === undefined || !HEX_DIGITS.test(ch)) return null;
    value = value * 16 + Number.parseInt(ch, 16);
  }
  return { value, end: index + count };
}

function readOctal(
  text: string,
  index: number,
): { value: number; end: number } | null {
  let value = 0;
  let end = index;
  for (let i = 0; i < 3; i += 1) {
    const ch = text[index + i];
    if (ch === undefined || !/^[0-7]$/.test(ch)) break;
    value = value * 8 + Number.parseInt(ch, 8);
    end = index + i + 1;
  }
  return end === index ? null : { value, end };
}

function codePointToString(value: number): string | null {
  // Go rejects surrogate halves and values beyond U+10FFFF.
  if (value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) return null;
  return String.fromCodePoint(value);
}

/**
 * Decode the inner text of a Go interpreted string literal: the spec escapes
 * `single-char`, `\xhh`, `\ooo`, `\uhhhh` and `\Uhhhhhhhh`.
 * @param inner - Text between the quotes, escapes as written.
 * @returns Decoded text, or null when any escape is invalid so the caller can
 * fall back to the raw text.
 */
export function decodeGoEscapes(inner: string): string | null {
  let out = '';
  for (let i = 0; i < inner.length;) {
    const ch = inner[i];
    if (ch === undefined) break;
    if (ch !== '\\') {
      out += ch;
      i += 1;
      continue;
    }
    const next = inner[i + 1];
    if (next === undefined) return null;
    const single = SINGLE_ESCAPES.get(next);
    if (single !== undefined) {
      out += single;
      i += 2;
      continue;
    }
    if (next === 'x') {
      const hex = readHex(inner, i + 2, 2);
      if (!hex) return null;
      out += String.fromCharCode(hex.value);
      i = hex.end;
      continue;
    }
    if (next === 'u' || next === 'U') {
      const count = next === 'u' ? 4 : 8;
      const hex = readHex(inner, i + 2, count);
      if (!hex) return null;
      const decoded = codePointToString(hex.value);
      if (!decoded) return null;
      out += decoded;
      i = hex.end;
      continue;
    }
    const octal = readOctal(inner, i + 1);
    if (!octal) return null;
    out += String.fromCharCode(octal.value);
    i = octal.end;
  }
  return out;
}

function positionOf(node: SyntaxNode): {
  line: number;
  column: number;
  offset: number;
} {
  return {
    line: node.startPosition.row + 1,
    column: node.startPosition.column + 1,
    offset: node.startIndex,
  };
}

function collectStrings(root: SyntaxNode): ExtractedString[] {
  const out: ExtractedString[] = [];
  const visit = (node: SyntaxNode): void => {
    if (node.type === 'interpreted_string_literal') {
      const pieces = node.children.filter(
        (child) =>
          child.type === 'interpreted_string_literal_content' ||
          child.type === 'escape_sequence',
      );
      const first = pieces[0];
      if (first) {
        const inner = pieces.map((piece) => piece.text).join('');
        const decoded = pieces.some((piece) => piece.type === 'escape_sequence')
          ? decodeGoEscapes(inner)
          : inner;
        const at = positionOf(first);
        out.push({
          text: decoded ?? inner,
          line: at.line,
          column: at.column,
          offset: at.offset,
        });
      }
    } else if (node.type === 'raw_string_literal') {
      const content = node.children.find(
        (child) => child.type === 'raw_string_literal_content',
      );
      if (content) {
        const at = positionOf(content);
        out.push({
          text: content.text,
          line: at.line,
          column: at.column,
          offset: at.offset,
        });
      }
    }
    for (const child of node.children) visit(child);
  };
  visit(root);
  return out;
}

const parser = new Parser();
parser.setLanguage(Go);

/**
 * Extract Go interpreted and raw string literals. Rune literals and comments
 * are not string content and are skipped entirely; an invalid escape leaves an
 * interpreted literal's text raw (escapes as written).
 * @param content - Go source text.
 * @returns Literal contents with 1-based positions inside `content`.
 */
export function extractGoStrings(content: string): ExtractedString[] {
  let tree;
  try {
    tree = parser.parse(content);
  } catch {
    return [];
  }
  return collectStrings(tree.rootNode);
}
