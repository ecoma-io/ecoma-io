import type { Rule } from 'eslint';
import { validateEnglishOnly } from '../../../../../../libs/foundation/quality/english-validator/index';

import { describeFindings } from './findings';
import { testTitleOf } from './test-title';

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
        const title = testTitleOf(node);
        if (title === null) return;

        const result = validateEnglishOnly(title.text);
        if (result.verdict !== 'BLOCK') return;
        context.report({
          node: title.argument,
          messageId: 'notEnglish',
          data: { findings: describeFindings(result.findings) },
        });
      },
    };
  },
};

export default rule;
