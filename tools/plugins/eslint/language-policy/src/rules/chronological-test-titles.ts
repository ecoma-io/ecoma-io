import type { Rule } from 'eslint';

import { testTitleOf } from './test-title';

// Từ ngữ mang dòng lịch sử của mã nguồn (phase/epic/ticket/PR/refactor) hoặc
// đối chiếu trước–sau ("previously", "no longer") — policy cấm trong title
// test vì title phải mô tả behavior/logic, không mô tả dòng đời của thay đổi.
// Danh sách giữ chặt để tránh false positive với domain vocabulary: các từ
// như "renamed"/"removed" (status của diff) hay "migrates" (behavior của
// feature migration) vừa là chronology vừa là domain term nên không đưa vào.
const CHRONOLOGY_PATTERN = new RegExp(
  [
    // Tham chiếu ticket/PR đứng trước nhánh từ đơn để match báo đúng cả số
    // (regex JS chọn alternative đầu tiên khớp tại vị trí sớm nhất).
    String.raw`\b(?:gh|github|prs?|issues?|tickets?)\s*[#-]?\s*\d+\b`,
    String.raw`\b(?:previously|used to|no longer|now that)\b`,
    String.raw`\brefactor(?:ed|ing)?\b`,
    String.raw`\bbackport(?:ed|ing)?\b`,
    String.raw`\bhotfix(?:ed|ing)?\b`,
    String.raw`\b(?:phase|epic|sprint|milestone|ticket|roadmap|backlog)s?\b`,
  ].join('|'),
  'i',
);

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Reject describe/it/test titles carrying implementation chronology: phases, epics, tickets, PR references, or before/after wording.',
    },
    schema: [],
    messages: {
      chronologicalTitle:
        'Test title describes implementation chronology ("{{match}}"), not behavior. Titles must state behavior or logic — no phases, epics, tickets, PRs, or before/after wording.',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const title = testTitleOf(node);
        if (title === null) return;

        const match = CHRONOLOGY_PATTERN.exec(title.text);
        if (match === null) return;
        context.report({
          node: title.argument,
          messageId: 'chronologicalTitle',
          data: { match: match[0] },
        });
      },
    };
  },
};

export default rule;
