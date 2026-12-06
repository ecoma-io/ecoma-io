import { RuleTester } from 'eslint';
import markdown from '@eslint/markdown';
import rule from './english-headings';

const ruleTester = new RuleTester({
  plugins: { markdown },
  language: 'markdown/gfm',
});

ruleTester.run('english-headings', rule, {
  valid: [
    {
      name: 'accepts an English heading',
      code: '# Getting started',
    },
    {
      name: 'accepts an English heading with em-dash punctuation',
      code: '# Step 1 — Check first',
    },
    {
      name: 'accepts a heading whose code span is not prose',
      code: '### Durations — `--ecoma-duration-*`',
    },
    {
      name: 'accepts Vietnamese body prose under an English heading',
      code: '# Overview\n\nNội dung tiếng Việt ở body không bị rule này chạm tới.',
    },
    {
      name: 'accepts a single weak ambiguous word verdict REVIEW',
      code: '# cat',
    },
    {
      name: 'ignores shell comments inside fenced code blocks',
      code: '```sh\n# đây là comment shell không phải heading\n```',
    },
    {
      name: 'skips a heading with only a code span',
      code: '## `--flag`',
    },
    {
      name: 'skips a heading whose only non-English token is a code span',
      code: '## `dangnhap`',
    },
    {
      name: 'accepts a mixed bold and code-span heading',
      code: '## **Setup** `--flag`',
    },
  ],
  invalid: [
    {
      name: 'reports a Vietnamese diacritics heading',
      code: '# Hướng dẫn sử dụng',
      errors: [{ messageId: 'notEnglish' }],
    },
    {
      name: 'reports an ASCII Vietnamese word from the wordlist',
      code: '## loi dang nhap',
      errors: [
        {
          message:
            'Heading is not English: "loi" (vi), "nhap" (vi). See the english-validator wordlist policy. Note: ASCII Vietnamese outside the wordlist and genuinely ambiguous phrasing are not detectable.',
        },
      ],
    },
    {
      name: 'reports a non-English Latin word',
      code: '### Actualizar datos',
      errors: [{ messageId: 'notEnglish' }],
    },
    {
      name: 'reports a Vietnamese heading around English words',
      code: '## Quy ước tích hợp component',
      errors: [{ messageId: 'notEnglish' }],
    },
    {
      name: 'reports a Vietnamese heading wrapped in bold',
      code: '## **Quy ước tích hợp component**',
      errors: [{ messageId: 'notEnglish' }],
    },
    {
      name: 'reports a Spanish heading wrapped in emphasis',
      code: '## *Actualizado perfil*',
      errors: [{ messageId: 'notEnglish' }],
    },
    {
      name: 'reports non-English heading text inside a link',
      code: '## [loi dang nhap](target.md)',
      errors: [{ messageId: 'notEnglish' }],
    },
  ],
});
