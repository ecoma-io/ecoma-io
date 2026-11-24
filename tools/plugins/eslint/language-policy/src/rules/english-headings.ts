import type { Rule } from 'eslint';
import { validateEnglishOnly } from '../../../../../../libs/foundation/quality/english-validator/index';

import { describeFindings } from './findings';

// Heading mdast không nằm trong RuleListener estree nên không có type sẵn;
// rule chỉ cần text node, giữ payload type tối thiểu.
interface HeadingNode {
  children: Array<{ type: string; value?: string }>;
}

// Code span (identifier, flag CLI...) giữ nguyên trong message nhưng không
// đưa vào validator: token như `--ecoma-duration-*` không phải prose.
function headingText(node: HeadingNode): string {
  return node.children
    .filter((child) => child.type === 'text')
    .map((child) => child.value ?? '')
    .join('');
}

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require markdown heading text to pass the english-validator policy (verdict BLOCK fails).',
    },
    schema: [],
    messages: {
      notEnglish:
        'Heading is not English: {{findings}}. See the english-validator wordlist policy. Note: ASCII Vietnamese outside the wordlist and genuinely ambiguous phrasing are not detectable.',
    },
  },
  create(context) {
    return {
      // mdast node type là chữ thường, khác estree vốn PascalCase.
      heading(node: unknown) {
        const heading = node as HeadingNode;
        const text = headingText(heading);
        if (text.trim() === '') return;
        const result = validateEnglishOnly(text);
        if (result.verdict !== 'BLOCK') return;
        context.report({
          node: node as Rule.Node,
          messageId: 'notEnglish',
          data: { findings: describeFindings(result.findings) },
        });
      },
    };
  },
};

export default rule;
