import type { Rule } from 'eslint';
import { validateEnglishOnly } from '../../../../../../libs/foundation/quality/english-validator/index';

import { describeFindings } from './findings';

// Heading mdast không nằm trong RuleListener estree nên không có type sẵn;
// rule chỉ cần text node, giữ payload type tối thiểu.
interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
}

// mdast lồng text dưới strong/em/link nên phải đi đệ quy. Code span
// (identifier, flag CLI) và inline html không phải prose nên bỏ qua; heading
// không nằm trong phạm vi vì english-headings của language-policy đã phủ
// trên mọi .md — scan thêm sẽ double-report.
function proseText(node: MdastNode): string {
  if (node.type === 'inlineCode' || node.type === 'html') return '';
  if (node.type === 'text') return node.value ?? '';
  return (node.children ?? []).map(proseText).join('');
}

// Frontmatter YAML được scan nguyên khối: description của skill là prose
// tiếng Anh theo policy, còn key/path thì tokenizer của validator coi là
// neutral nên không sinh finding giả.
const PROSE_NODES: ReadonlyArray<{
  type: string;
  label: string;
}> = [
  { type: 'paragraph', label: 'Paragraph' },
  { type: 'tableCell', label: 'Table cell' },
  { type: 'yaml', label: 'Frontmatter' },
];

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require agent docs prose (paragraphs, table cells, frontmatter) to pass the english-validator policy (verdict BLOCK fails).',
    },
    schema: [],
    messages: {
      notEnglish:
        '{{label}} is not English: {{findings}}. See the english-validator wordlist policy. Note: ASCII Vietnamese outside the wordlist and genuinely ambiguous phrasing are not detectable.',
    },
  },
  create(context) {
    const visitor = (label: string) => (node: unknown) => {
      const mdast = node as MdastNode;
      const text =
        mdast.type === 'yaml' ? (mdast.value ?? '') : proseText(mdast);
      if (text.trim() === '') return;
      const result = validateEnglishOnly(text);
      if (result.verdict !== 'BLOCK') return;
      context.report({
        node: node as Rule.Node,
        messageId: 'notEnglish',
        data: { label, findings: describeFindings(result.findings) },
      });
    };
    return Object.fromEntries(
      PROSE_NODES.map(({ type, label }) => [type, visitor(label)]),
    );
  },
};

export default rule;
