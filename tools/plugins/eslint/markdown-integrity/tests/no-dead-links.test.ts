import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  mkdirSync,
  existsSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, expect } from 'vitest';
import { RuleTester } from 'eslint';
import markdown from '@eslint/markdown';
import rule from '../src/rules/no-dead-links';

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
// Link '/'-root resolve từ cwd của process (nx và hook git đều chạy ở workspace
// root); fixture đặt ngay tại cwd. Tên duy nhất theo run để các run song song
// trên cùng repo không đụng tên fixture, và crash của run trước không đè lên
// fixture của run này.
const cwdFixtureName = `no-dead-links-cwd-${process.pid}-${Date.now()}.md`;
const cwdFixture = join(process.cwd(), cwdFixtureName);
writeFileSync(cwdFixture, '# CWD Fixture\n');
writeFileSync(join(fixtureDir, 'blank.png'), '');
// Target không phải markdown: GitHub coi fragment trên ảnh/mã là anchor
// platform, không phải heading cần so khớp.
writeFileSync(
  join(fixtureDir, 'logo.svg'),
  '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n',
);
writeFileSync(join(fixtureDir, 'code.ts'), 'export const value = 1;\n');
// Tên file chứa '%23' để test tách raw url trước khi decode.
writeFileSync(join(fixtureDir, 'a#b.md'), '# Hash In Name\n');
writeFileSync(join(fixtureDir, 'my file.md'), '# My File\n');
// Markdown không có heading: dùng để bảo đảm gate không bỏ qua deadFragment
// vì "target không có heading" (không được dùng lý luận đó làm cổng).
writeFileSync(join(fixtureDir, 'bare.md'), 'No headings in this document.\n');

afterAll(() => {
  rmSync(fixtureDir, { recursive: true, force: true });
  if (existsSync(cwdFixture)) {
    rmSync(cwdFixture);
  }
  expect(existsSync(fixtureDir)).toBe(false);
  expect(existsSync(cwdFixture)).toBe(false);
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
      code: `[root](/${cwdFixtureName})`,
      filename: join(fixtureDir, 'doc.md'),
    },
    {
      name: 'accepts a fragment on a non-markdown image target',
      code: '![logo](./logo.svg#gh-dark-mode-only)',
      filename: join(fixtureDir, 'doc.md'),
    },
    {
      name: 'accepts a line-anchor fragment on a code file target',
      code: '[code](./code.ts#L12)',
      filename: join(fixtureDir, 'doc.md'),
    },
    {
      name: 'accepts a percent-encoded target path with a space',
      code: '[shot](./my%20file.md)',
      filename: join(fixtureDir, 'doc.md'),
    },
    {
      name: 'accepts a percent-encoded fragment with diacritics',
      code: '[doc](./target.md#h%C6%B0%E1%BB%9Bng-d%E1%BA%ABn)',
      filename: join(fixtureDir, 'doc.md'),
    },
    {
      name: 'accepts a percent-encoded hash in the target filename',
      code: '[x](./a%23b.md)',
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
      name: 'reports a fragment missing from a markdown target without headings',
      code: '[plain](./bare.md#missing)',
      filename: join(fixtureDir, 'doc.md'),
      errors: [
        {
          messageId: 'deadFragment',
          data: { fragment: 'missing', target: './bare.md' },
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
