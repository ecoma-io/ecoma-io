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
 * Extract string literals from TS/JS source. StringLiterals are validated as
 * the raw text between the quotes (escapes stay as written); template
 * literals contribute each quasi's cooked value, so a `ế` escape inside a
 * template is still caught.
 * @param content - Source text of the file or of a script block.
 * @param kind - Script kind driving the parser dialect.
 * @returns Literal contents with positions inside `content`; empty on a
 * parse-level failure rather than crashing the run.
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
