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
  // Rust char loại bỏ nửa surrogate và giá trị vượt U+10FFFF.
  if (value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) return null;
  return String.fromCodePoint(value);
}

/**
 * Giải mã văn bản bên trong một string literal của Rust: escape `single-char`,
 * `\xHH` (chỉ ASCII), `\u{...}` với tối đa sáu chữ số hex và dấu `_` phân
 * cách, cùng backslash xuống dòng.
 * @param inner - Văn bản giữa hai dấu ngoặc kép, escape giữ nguyên như viết.
 * @returns Văn bản đã giải mã, hoặc null khi có escape không hợp lệ để caller
 * dùng lại văn bản thô.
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
    // Line continuation: bỏ qua backslash, ký tự xuống dòng và khoảng trắng
    // đầu dòng của dòng kế tiếp.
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

// Raw string (`r"..."`, `r#"..."#`) giữ nguyên nội dung, còn byte string
// (`b"..."`) là dữ liệu byte mà escape không mang tín hiệu ngôn ngữ, nên chỉ
// string literal thường được giải mã.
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
 * Trích xuất string và raw string literal của Rust. Char literal và comment
 * bị bỏ qua hoàn toàn; byte string đi qua `string_literal` kèm node nội dung
 * và được kiểm định nguyên văn; escape không hợp lệ giữ văn bản thô.
 * @param content - Văn bản nguồn Rust.
 * @returns Nội dung literal với vị trí 1-based bên trong `content`.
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

/**
 * Trích xuất line và block comment của Rust (bao gồm doc comment) qua node
 * comment của tree-sitter, nên marker comment bên trong string vẫn giữ nguyên
 * là literal.
 * @param content - Văn bản nguồn Rust.
 * @returns Văn bản comment (đã bỏ marker) với vị trí bên trong `content`.
 */
export function extractRustComments(content: string): ExtractedString[] {
  let tree;
  try {
    tree = parser.parse(content);
  } catch {
    return [];
  }
  const out: ExtractedString[] = [];
  const visit = (node: SyntaxNode): void => {
    if (node.type === 'line_comment' || node.type === 'block_comment') {
      const raw = node.text.replace(/\r?\n$/, '');
      const inner = raw.startsWith('//') ? raw.slice(2) : raw.slice(2, -2);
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
