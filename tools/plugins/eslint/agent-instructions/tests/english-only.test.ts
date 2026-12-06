import { RuleTester } from 'eslint';
import markdown from '@eslint/markdown';
import { validateEnglishOnly } from '../../../../../libs/foundation/quality/english-validator/index';
import rule from '../src/rules/english-only';
import { describeFindings } from '../src/rules/findings';

// RuleTester yêu cầu data khớp mọi placeholder của message nên findings
// được tính từ chính validator thay vì hardcode chuỗi.
function notEnglish(label: string, prose: string) {
  return {
    messageId: 'notEnglish',
    data: {
      label,
      findings: describeFindings(validateEnglishOnly(prose).findings),
    },
  };
}

// frontmatter bật tường minh khớp eslint.config.ts: không bật thì khối YAML
// bị parse thành content và rule yaml visitor không bao giờ chạy.
const ruleTester = new RuleTester({
  plugins: { markdown },
  language: 'markdown/gfm',
  languageOptions: { frontmatter: 'yaml' },
});

ruleTester.run('english-only', rule, {
  valid: [
    {
      name: 'accepts an English paragraph',
      code: 'Run the checks before pushing.',
    },
    {
      name: 'accepts a Vietnamese heading because english-headings owns headings',
      code: '# Tổng quan\n\nEnglish body prose.',
    },
    {
      name: 'accepts Vietnamese prose inside a fenced code block',
      code: '```sh\necho "nội dung tiếng Việt trong code"\n```',
    },
    {
      name: 'accepts a code span with non-English tokens because it is not prose',
      code: 'Run `đăng-nhập` before continuing.',
    },
    {
      name: 'accepts a single weak ambiguous word with verdict REVIEW',
      code: 'cat',
    },
    {
      name: 'accepts an English frontmatter',
      code: '---\nname: english-only\ndescription: Validate agent instructions in English.\n---\n\n# Overview',
    },
    {
      name: 'accepts an English table',
      code: '| Flag | Meaning |\n| ---- | ------- |\n| `--dry-run` | Print without writing |',
    },
  ],
  invalid: [
    {
      name: 'reports a paragraph containing Vietnamese diacritics',
      code: 'Nội dung này cần được dịch sang tiếng Anh.',
      errors: [
        notEnglish('Paragraph', 'Nội dung này cần được dịch sang tiếng Anh.'),
      ],
    },
    {
      name: 'reports a frontmatter description containing Vietnamese',
      code: '---\nname: skill\ndescription: Mô tả skill bằng tiếng Việt.\n---\n\n# Overview',
      errors: [
        notEnglish(
          'Frontmatter',
          'name: skill\ndescription: Mô tả skill bằng tiếng Việt.',
        ),
      ],
    },
    {
      name: 'reports a table cell containing Vietnamese',
      code: '| Flag | Meaning |\n| ---- | ------- |\n| `--dry-run` | Chạy thử không ghi |',
      errors: [notEnglish('Table cell', 'Chạy thử không ghi')],
    },
    {
      name: 'reports each failing paragraph separately',
      code: 'Mô tả tiếng Việt đầu tiên.\n\nMô tả tiếng Việt thứ hai.',
      errors: [
        notEnglish('Paragraph', 'Mô tả tiếng Việt đầu tiên.'),
        notEnglish('Paragraph', 'Mô tả tiếng Việt thứ hai.'),
      ],
    },
  ],
});
