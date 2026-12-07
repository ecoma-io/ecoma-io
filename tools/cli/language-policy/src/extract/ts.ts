import type { ExtractedString } from './shared';
import * as ts from 'typescript';

export type { ExtractedString } from './shared';

export function scriptKindFor(extension: string): ts.ScriptKind {
  switch (extension) {
    case 'tsx':
      return ts.ScriptKind.TSX;
    case 'jsx':
      return ts.ScriptKind.JSX;
    default:
      return ts.ScriptKind.TS;
  }
}

/**
 * Trích các string literal từ mã nguồn TS/JS. StringLiteral được kiểm định
 * bằng văn bản thô giữa hai dấu ngoặc (escape giữ như đã viết); template
 * literal đóng góp giá trị cooked của từng quasi, nên một escape `ế` bên trong
 * template vẫn bị phát hiện.
 * @param content - Mã nguồn của file hoặc của một khối script.
 * @param kind - Loại script quyết định dialect của parser.
 * @returns Nội dung các literal kèm vị trí bên trong `content`; rỗng khi lỗi
 * parse thay vì làm hỏng cả lượt chạy.
 */
export function extractTsStrings(
  content: string,
  kind: ts.ScriptKind = ts.ScriptKind.TS,
): ExtractedString[] {
  const out: ExtractedString[] = [];
  try {
    const sf = ts.createSourceFile(
      'input.ts',
      content,
      ts.ScriptTarget.Latest,
      true,
      kind,
    );
    const push = (text: string, node: ts.Node): void => {
      const { line, character } = sf.getLineAndCharacterOfPosition(
        node.getStart(sf),
      );
      out.push({
        text,
        line: line + 1,
        column: character + 1,
        offset: node.getStart(sf),
      });
    };
    const visit = (node: ts.Node): void => {
      if (ts.isStringLiteral(node)) {
        push(content.slice(node.getStart(sf) + 1, node.getEnd() - 1), node);
      } else if (ts.isNoSubstitutionTemplateLiteral(node)) {
        push(node.text, node);
      } else if (ts.isTemplateExpression(node)) {
        if (node.head.text !== '') push(node.head.text, node.head);
        for (const span of node.templateSpans) {
          if (span.literal.text !== '') push(span.literal.text, span.literal);
        }
      }
      node.forEachChild(visit);
    };
    visit(sf);
  } catch {
    return out;
  }
  return out;
}

/**
 * Trích comment dòng và khối từ mã nguồn TS/JS qua các vùng comment trên AST,
 * để dấu mở comment bên trong string literal vẫn giữ nguyên literal.
 * @param content - Mã nguồn của file hoặc của một khối script.
 * @param kind - Loại script quyết định dialect của parser.
 * @returns Nội dung comment (đã bỏ marker) kèm vị trí bên trong `content`.
 */
export function extractTsComments(
  content: string,
  kind: ts.ScriptKind = ts.ScriptKind.TS,
): ExtractedString[] {
  const out: ExtractedString[] = [];
  try {
    const sf = ts.createSourceFile(
      'input.ts',
      content,
      ts.ScriptTarget.Latest,
      true,
      kind,
    );
    const seen = new Set<number>();
    const visit = (node: ts.Node): void => {
      const ranges = [
        ...(ts.getLeadingCommentRanges(sf.text, node.getFullStart()) ?? []),
        ...(ts.getTrailingCommentRanges(sf.text, node.getEnd()) ?? []),
      ];
      for (const range of ranges) {
        if (seen.has(range.pos)) continue;
        seen.add(range.pos);
        const text = sf.text.slice(range.pos, range.end);
        const inner = text.startsWith('//') ? text.slice(2) : text.slice(2, -2);
        const { line, character } = sf.getLineAndCharacterOfPosition(
          range.pos + 2,
        );
        out.push({
          text: inner,
          line: line + 1,
          column: character + 1,
          offset: range.pos + 2,
        });
      }
      node.forEachChild(visit);
    };
    visit(sf);
  } catch {
    return out;
  }
  return out;
}
