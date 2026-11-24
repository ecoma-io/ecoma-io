import type { Rule } from 'eslint';
import { validateEnglishOnly } from '../../../../../../libs/foundation/quality/english-validator/index';

import { describeFindings } from './findings';

const TEST_METHODS = new Set(['describe', 'it', 'test']);

// Kiểu node cho việc đi ngược chuỗi callee, rút ra từ NodeListener vì types
// estree của `eslint` không export trực tiếp để import.
type CalleeNode = NonNullable<
  Parameters<NonNullable<Rule.NodeListener['CallExpression']>>[0]
>['callee'];

function testMethod(node: CalleeNode): string | null {
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression' && !node.computed) {
    return testMethod(node.object);
  }
  if (node.type === 'CallExpression') return testMethod(node.callee);
  return null;
}

// Policy theo contract của english-validator: chỉ BLOCK là chắc chắn vi phạm;
// REVIEW (từ WEAK đơn lẻ, ≥2 từ WEAK cùng ngôn ngữ) và ALLOW được thông qua.
const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require the first argument of describe/it/test to pass the english-validator policy (verdict BLOCK fails).',
    },
    schema: [],
    messages: {
      notEnglish:
        'Test title is not English: {{findings}}. See the english-validator wordlist policy. Note: ASCII Vietnamese outside the wordlist and genuinely ambiguous phrasing are not detectable.',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const method = testMethod(node.callee);
        if (method === null || !TEST_METHODS.has(method)) return;

        const firstArgument = node.arguments[0];
        if (
          firstArgument === undefined ||
          firstArgument.type === 'SpreadElement'
        ) {
          return;
        }
        let title: string;
        if (
          firstArgument.type === 'Literal' &&
          typeof firstArgument.value === 'string'
        ) {
          title = firstArgument.value;
        } else if (firstArgument.type === 'TemplateLiteral') {
          // Chỉ văn bản tĩnh của quasis; phần expression không suy đoán được.
          // Join bằng space để hai quasis không dính thành một token giả.
          title = firstArgument.quasis
            .map((quasi) => quasi.value.cooked ?? quasi.value.raw)
            .join(' ');
        } else {
          return;
        }

        const result = validateEnglishOnly(title);
        if (result.verdict !== 'BLOCK') return;
        context.report({
          node: firstArgument,
          messageId: 'notEnglish',
          data: { findings: describeFindings(result.findings) },
        });
      },
    };
  },
};

export default rule;
