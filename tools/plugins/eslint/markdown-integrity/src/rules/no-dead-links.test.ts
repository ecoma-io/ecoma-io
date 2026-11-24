import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll } from 'vitest';
import { RuleTester } from 'eslint';
import markdown from '@eslint/markdown';
import rule from './no-dead-links';

// Rule đọc file target trên đĩa nên mỗi fixture là một thư mục temp thật;
// `code` của RuleTester là nội dung virtual, `filename` trỏ vào fixture.
// Tạo ở module scope: object cases bên dưới được đánh giá lúc module load,
// trước khi bất kỳ beforeAll hook nào chạy.
const fixtureDir = mkdtempSync(join(tmpdir(), 'no-dead-links-'));
writeFileSync(
  join(fixtureDir, 'target.md'),
  ['# Alpha', '## Beta Section', '## Hướng dẫn', '### `--flag-code`', ''].join(
    '\n',
  ),
);
mkdirSync(join(fixtureDir, 'nested'));
writeFileSync(
  join(fixtureDir, 'nested', 'child.md'),
  '# Child\n\n## Child Heading\n',
);
// Link '/'-root resolve từ cwd của process (nx/lefthook đều chạy ở workspace
// root); fixture đặt ngay tại cwd để test đúng hành vi đó.
const cwdFixture = join(process.cwd(), 'no-dead-links-cwd-fixture.md');
writeFileSync(cwdFixture, '# CWD Fixture\n');
writeFileSync(join(fixtureDir, 'blank.png'), '');

afterAll(() => {
  rmSync(fixtureDir, { recursive: true, force: true });
  rmSync(cwdFixture, { force: true });
});

const ruleTester = new RuleTester({
  plugins: { markdown },
  language: 'markdown/gfm',
});

ruleTester.run('no-dead-links', rule, {
  valid: [
    {
      name: 'accepts a link to an existing file without fragment',
      code: '[doc](./target.md)',
      filename: join(fixtureDir, 'doc.md'),
    },
    {
      name: 'accepts a link to an existing file with matching fragment',
      code: '[doc](./target.md#beta-section)',
      filename: join(fixtureDir, 'doc.md'),
    },
    {
      name: 'accepts a fragment matching a heading with diacritics',
      code: '[doc](target.md#hướng-dẫn)',
      filename: join(fixtureDir, 'doc.md'),
    },
    {
      name: 'accepts a fragment matching a code span heading',
      code: '[doc](./target.md#--flag-code)',
      filename: join(fixtureDir, 'doc.md'),
    },
    {
      name: 'accepts a link into a nested directory',
      code: '[child](nested/child.md#child-heading)',
      filename: join(fixtureDir, 'doc.md'),
    },
    {
      name: 'accepts an image to an existing file',
      code: '![screenshot](./blank.png)',
      filename: join(fixtureDir, 'doc.md'),
    },
    {
      name: 'accepts a definition to an existing file',
      code: '[ref]: ./target.md',
      filename: join(fixtureDir, 'doc.md'),
    },
    {
      name: 'skips same-document anchors',
      code: '[section](#beta-section)',
      filename: join(fixtureDir, 'doc.md'),
    },
    {
      name: 'skips absolute URLs',
      code: '[site](https://example.com/a.md#nope)',
      filename: join(fixtureDir, 'doc.md'),
    },
    {
      name: 'skips mailto URLs',
      code: '[mail](mailto:a@b.c)',
      filename: join(fixtureDir, 'doc.md'),
    },
    {
      name: 'skips protocol-relative URLs',
      code: '[cdn](//cdn.example.com/x.png)',
      filename: join(fixtureDir, 'doc.md'),
    },
    {
      name: 'accepts a repo-root-relative link resolved from cwd',
      code: '[root](/no-dead-links-cwd-fixture.md)',
      filename: join(fixtureDir, 'doc.md'),
    },
  ],
  invalid: [
    {
      name: 'reports a link to a missing file',
      code: '[ghost](./missing.md)',
      filename: join(fixtureDir, 'doc.md'),
      errors: [{ messageId: 'deadTarget', data: { target: './missing.md' } }],
    },
    {
      name: 'reports a fragment missing from an existing target',
      code: '[doc](./target.md#no-such-section)',
      filename: join(fixtureDir, 'doc.md'),
      errors: [
        {
          messageId: 'deadFragment',
          data: { fragment: 'no-such-section', target: './target.md' },
        },
      ],
    },
    {
      name: 'reports a fragment on a missing file only once',
      code: '[ghost](./missing.md#section)',
      filename: join(fixtureDir, 'doc.md'),
      errors: [{ messageId: 'deadTarget', data: { target: './missing.md' } }],
    },
    {
      name: 'reports a dead image target',
      code: '![ghost](./missing.png)',
      filename: join(fixtureDir, 'doc.md'),
      errors: [{ messageId: 'deadTarget', data: { target: './missing.png' } }],
    },
    {
      name: 'reports a definition pointing at a missing fragment',
      code: '[ref]: ./nested/child.md#missing-anchor',
      filename: join(fixtureDir, 'doc.md'),
      errors: [
        {
          messageId: 'deadFragment',
          data: { fragment: 'missing-anchor', target: './nested/child.md' },
        },
      ],
    },
  ],
});
