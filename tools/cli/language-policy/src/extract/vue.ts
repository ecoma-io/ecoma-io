import type { ExtractedString } from './shared';
import { compileTemplate, parse as parseSfc } from '@vue/compiler-sfc';
import { extractTsComments, extractTsStrings } from './ts';

export type { ExtractedString } from './shared';

const NODE_TEXT = 2;
const NODE_ATTRIBUTE = 6;

interface Position {
  line: number;
  column: number;
  offset: number;
}

interface BlockLike {
  content: string;
  loc: { start: Position };
}

// Tập con cấu trúc của template AST Vue mà bước duyệt này cần: node TEXT và
// giá trị attribute tĩnh mang runtime string; directive, comment và nội suy
// thì không.
interface WalkNode {
  type: number;
  loc?: { start: Position };
  content?: string;
  children?: readonly WalkNode[];
  props?: readonly WalkNode[];
  value?: { loc?: { start: Position }; content?: string };
}

// loc.start của block trong Vue SFC trỏ vào ký tự đầu của nội dung block, nên
// một vị trí đo bên trong nội dung ánh xạ ra file bằng một offset hằng (dòng 1
// giữ độ lệch cột, các dòng sau chỉ lệch dòng).
function mapPosition(at: Position, base: Position): Position {
  return {
    line: base.line + at.line - 1,
    column: at.line === 1 ? base.column + at.column - 1 : at.column,
    offset: base.offset + at.offset,
  };
}

function collectFromBlock(
  strings: ExtractedString[],
  block: BlockLike | null | undefined,
): void {
  if (!block) return;
  for (const extracted of extractTsStrings(block.content)) {
    const at = mapPosition(extracted, block.loc.start);
    strings.push({
      text: extracted.text,
      line: at.line,
      column: at.column,
      offset: at.offset,
    });
  }
}

function visitNode(
  node: WalkNode,
  base: Position,
  strings: ExtractedString[],
): void {
  if (node.type === NODE_TEXT && node.loc) {
    const at = mapPosition(node.loc.start, base);
    strings.push({
      text: node.content ?? '',
      line: at.line,
      column: at.column,
      offset: at.offset,
    });
  }
  if (node.type === NODE_ATTRIBUTE && node.value?.loc) {
    // loc của giá trị attribute phủ trọn literal có dấu ngoặc, nên dịch một
    // cột để trỏ vào ký tự nội dung đầu tiên.
    const at = mapPosition(
      { ...node.value.loc.start, column: node.value.loc.start.column + 1 },
      base,
    );
    strings.push({
      text: node.value.content ?? '',
      line: at.line,
      column: at.column,
      offset: at.offset,
    });
  }
  for (const child of node.children ?? []) visitNode(child, base, strings);
  for (const prop of node.props ?? []) visitNode(prop, base, strings);
}

/**
 * Trích runtime string từ một Vue SFC: khối script và script setup qua bộ trích
 * TS, node TEXT của template và giá trị attribute tĩnh qua template AST, tất cả
 * báo tại vị trí thật trong file. Comment template và biểu thức nội suy không
 * phải runtime string nên bị bỏ qua.
 * @param content - Toàn bộ mã nguồn SFC.
 * @returns Nội dung các literal kèm vị trí 1-based bên trong `content`.
 */
export function extractVueStrings(content: string): ExtractedString[] {
  let descriptor;
  try {
    descriptor = parseSfc(content, { filename: 'component.vue' }).descriptor;
  } catch {
    return [];
  }
  const strings: ExtractedString[] = [];
  collectFromBlock(strings, descriptor.script);
  collectFromBlock(strings, descriptor.scriptSetup);
  const template = descriptor.template;
  if (template) {
    let ast;
    try {
      ast = compileTemplate({
        source: template.content,
        filename: 'template.vue',
        id: 'english-strings',
      }).ast;
    } catch {
      ast = undefined;
    }
    if (ast) visitNode(ast as WalkNode, template.loc.start, strings);
  }
  return strings;
}

const HTML_COMMENT = /<!--([\s\S]*?)--!?>/g;

/**
 * Trích comment từ một Vue SFC: khối script và script setup qua bộ trích comment
 * TS, comment HTML của template bằng quét marker trên nội dung template thô, tất
 * cả báo tại vị trí thật trong file.
 * @param content - Toàn bộ mã nguồn SFC.
 * @returns Nội dung comment (đã bỏ marker) kèm vị trí bên trong `content`.
 */
export function extractVueComments(content: string): ExtractedString[] {
  let descriptor;
  try {
    descriptor = parseSfc(content, { filename: 'component.vue' }).descriptor;
  } catch {
    return [];
  }
  const comments: ExtractedString[] = [];
  const fromBlock = (block: BlockLike | null | undefined): void => {
    if (!block) return;
    for (const extracted of extractTsComments(block.content)) {
      const at = mapPosition(extracted, block.loc.start);
      comments.push({
        text: extracted.text,
        line: at.line,
        column: at.column,
        offset: at.offset,
      });
    }
  };
  fromBlock(descriptor.script);
  fromBlock(descriptor.scriptSetup);
  const template = descriptor.template;
  if (template) {
    const source = template.content;
    const base = template.loc.start;
    HTML_COMMENT.lastIndex = 0;
    for (
      let match = HTML_COMMENT.exec(source);
      match !== null;
      match = HTML_COMMENT.exec(source)
    ) {
      const contentIndex = match.index + 4;
      const before = source.slice(0, contentIndex);
      const newline = before.lastIndexOf('\n');
      const mapped = mapPosition(
        {
          line: newline === -1 ? 1 : before.split('\n').length,
          column: newline === -1 ? contentIndex + 1 : contentIndex - newline,
          offset: contentIndex,
        },
        base,
      );
      comments.push({
        text: match[1] ?? '',
        line: mapped.line,
        column: mapped.column,
        offset: mapped.offset,
      });
    }
  }
  return comments;
}
