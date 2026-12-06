import type { Rule, SourceCode } from 'eslint';
import type { AST } from 'jsonc-eslint-parser';
import { propertiesNamed } from '../property-lookup';

// Index ngoài biên trả undefined, coi như không phải whitespace.
function isWhitespace(char: string | undefined): boolean {
  return char !== undefined && /\s/.test(char);
}

/**
 * Build a range that removes the property plus one adjacent comma so the
 * remaining object stays valid JSON.
 * @returns Vị trí `[start, end)` cần xoá khỏi source text.
 */
function removalRange(
  prop: AST.JSONProperty,
  sourceCode: SourceCode,
): [number, number] {
  const text = sourceCode.text;
  const [start, end] = prop.range;

  let after = end;
  while (after < text.length && isWhitespace(text[after])) after++;
  if (text[after] === ',') {
    // Keep the whitespace after the comma: it indents the next property.
    let before = start;
    while (before > 0 && isWhitespace(text[before - 1])) before--;
    return [before, after + 1];
  }

  let before = start;
  while (before > 0 && isWhitespace(text[before - 1])) before--;
  if (text[before - 1] === ',') before--;
  return [before, end];
}

const rule: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow the redundant "root" property: Nx derives the project root from the project.json location, and a wrong value silently relocates the project.',
    },
    schema: [],
    messages: {
      duplicateKey:
        'Duplicate key "{{key}}" — the last occurrence wins in JSON.parse',
      noProjectRoot:
        'The "root" property is redundant. Nx derives the project root from the project.json location; a wrong value silently relocates the project.',
    },
    fixable: 'code',
  },
  create(context) {
    const program = context.sourceCode.ast as unknown as AST.JSONProgram;
    // Cast từ `unknown`: body có thể rỗng ở runtime nên khai báo undefined-bility
    // thật thay vì tin kiểu tuple của parser.
    const statement = program.body[0] as
      AST.JSONExpressionStatement | undefined;
    if (statement?.type !== 'JSONExpressionStatement') return {};
    const root = statement.expression;
    if (root.type !== 'JSONObjectExpression') return {};

    const rootProps = propertiesNamed(root, 'root');
    if (rootProps.length === 0) return {};

    for (const prop of rootProps.slice(0, -1)) {
      context.report({
        node: prop,
        messageId: 'duplicateKey',
        data: { key: 'root' },
      });
    }
    for (const rootProp of rootProps) {
      context.report({
        node: rootProp,
        messageId: 'noProjectRoot',
        fix(fixer) {
          return fixer.removeRange(removalRange(rootProp, context.sourceCode));
        },
      });
    }
    return {};
  },
};

export default rule;
