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
  // Go từ chối nửa surrogate và giá trị vượt U+10FFFF.
  if (value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) return null;
  return String.fromCodePoint(value);
}

/**
 * Giải mã văn bản bên trong một string literal dạng interpreted của Go: các
 * escape theo spec `single-char`, `\xhh`, `\ooo`, `\uhhhh` và `\Uhhhhhhhh`.
 * @param inner - Văn bản giữa hai dấu ngoặc, giữ nguyên escape như đã viết.
 * @returns Văn bản đã giải mã, hoặc null khi có escape không hợp lệ để caller
 * quay lại dùng văn bản thô.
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
 * Trích các string literal interpreted và raw của Go. Rune literal và comment
 * không phải nội dung chuỗi nên bị bỏ hoàn toàn; escape không hợp lệ khiến văn
 * bản của literal interpreted giữ nguyên thô (escape như đã viết).
 * @param content - Mã nguồn Go.
 * @returns Nội dung các literal kèm vị trí 1-based bên trong `content`.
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

/**
 * Trích comment dòng và khối của Go qua các node comment của tree-sitter, để
 * dấu mở comment bên trong string literal vẫn giữ nguyên literal.
 * @param content - Mã nguồn Go.
 * @returns Nội dung comment (đã bỏ marker) kèm vị trí bên trong `content`.
 */
export function extractGoComments(content: string): ExtractedString[] {
  let tree;
  try {
    tree = parser.parse(content);
  } catch {
    return [];
  }
  const out: ExtractedString[] = [];
  const visit = (node: SyntaxNode): void => {
    if (node.type === 'comment') {
      const inner = node.text.startsWith('//')
        ? node.text.slice(2)
        : node.text.slice(2, -2);
      out.push({
        text: inner,
        line: node.startPosition.row + 1,
        column: node.startPosition.column + 3,
        offset: node.startIndex + 2,
      });
    }
    for (const child of node.children) visit(child);
  };
  visit(tree.rootNode);
  return out;
}
