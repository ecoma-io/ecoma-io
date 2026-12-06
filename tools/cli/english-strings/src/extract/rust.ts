import type { ExtractedString } from './shared';
import Parser, { type SyntaxNode } from 'tree-sitter';
import Rust from 'tree-sitter-rust';

const SINGLE_ESCAPES = new Map<string, string>([
  ['n', '\n'],
  ['r', '\r'],
  ['t', '\t'],
  ['\\', '\\'],
  ["'", "'"],
  ['"', '"'],
  ['0', '\0'],
]);

const HEX_DIGITS = /^[0-9a-fA-F]$/;

function codePointToString(value: number): string | null {
  // Rust chars exclude surrogate halves and values beyond U+10FFFF.
  if (value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) return null;
  return String.fromCodePoint(value);
}

/**
 * Decode the inner text of a Rust string literal: `single-char` escapes,
 * `\xHH` (ASCII only), `\u{...}` with up to six hex digits and `_` separators,
 * and the line-continuation backslash.
 * @param inner - Text between the quotes, escapes as written.
 * @returns Decoded text, or null when any escape is invalid so the caller can
 * fall back to the raw text.
 */
export function decodeRustEscapes(inner: string): string | null {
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
      let value = 0;
      let digits = 0;
      while (digits < 2) {
        const hex = inner[i + 2 + digits];
        if (hex === undefined || !HEX_DIGITS.test(hex)) break;
        value = value * 16 + Number.parseInt(hex, 16);
        digits += 1;
      }
      if (digits !== 2 || value > 0x7f) return null;
      out += String.fromCharCode(value);
      i += 4;
      continue;
    }
    if (next === 'u') {
      if (inner[i + 2] !== '{') return null;
      let value = 0;
      let digits = 0;
      let j = i + 3;
      while (j < inner.length) {
        const hex = inner[j];
        if (hex === '_') {
          j += 1;
          continue;
        }
        if (hex === undefined || !HEX_DIGITS.test(hex)) break;
        value = value * 16 + Number.parseInt(hex, 16);
        digits += 1;
        if (digits > 6) return null;
        j += 1;
      }
      if (digits === 0 || inner[j] !== '}') return null;
      const decoded = codePointToString(value);
      if (!decoded) return null;
      out += decoded;
      i = j + 1;
      continue;
    }
    // Line continuation: skip the backslash, the newline and leading
    // whitespace of the next line.
    if (next === '\n' || next === '\r') {
      let j = i + 1;
      while (j < inner.length) {
        const c = inner[j];
        if (c === '\n' || c === '\r' || c === ' ' || c === '\t') {
          j += 1;
          continue;
        }
        break;
      }
      i = j;
      continue;
    }
    return null;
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

// Raw strings (`r"..."`, `r#"..."#`) keep their content verbatim, and byte
// strings (`b"..."`) are byte data whose escapes carry no language signal,
// so only regular string literals decode.
function collectStrings(root: SyntaxNode): ExtractedString[] {
  const out: ExtractedString[] = [];
  const visit = (node: SyntaxNode): void => {
    if (node.type === 'string_literal' || node.type === 'raw_string_literal') {
      const isByte =
        node.type === 'string_literal' && /^b[rt]?"/.test(node.text);
      const pieces = node.children.filter(
        (child) =>
          child.type === 'string_content' || child.type === 'escape_sequence',
      );
      const first = pieces[0];
      if (first) {
        const inner = pieces.map((piece) => piece.text).join('');
        const decoded =
          !isByte && pieces.some((piece) => piece.type === 'escape_sequence')
            ? decodeRustEscapes(inner)
            : inner;
        const at = positionOf(first);
        out.push({
          text: decoded ?? inner,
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
parser.setLanguage(Rust);

/**
 * Extract Rust string and raw string literals. Char literals and comments are
 * skipped entirely; byte strings surface through `string_literal` with a
 * content child and are validated as-is; an invalid escape leaves a regular
 * literal's text raw.
 * @param content - Rust source text.
 * @returns Literal contents with 1-based positions inside `content`.
 */
export function extractRustStrings(content: string): ExtractedString[] {
  let tree;
  try {
    tree = parser.parse(content);
  } catch {
    return [];
  }
  return collectStrings(tree.rootNode);
}
