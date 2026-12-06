import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';
import { RuleTester } from 'eslint';
import * as jsoncParser from 'jsonc-eslint-parser';
import rule from '../src/rules/targets-exist';

// Fixture tạm trên đĩa vì rule kiểm tra sự tồn tại của target bằng statSync.
// Tạo ở module scope vì danh sách test case cần path NGAY lúc định nghĩa.
const fixtureRoot = mkdtempSync(join(tmpdir(), 'targets-exist-'));
// Target dạng file rõ ràng.
mkdirSync(join(fixtureRoot, 'lib', 'src'), { recursive: true });
writeFileSync(join(fixtureRoot, 'lib', 'src', 'index.ts'), 'export {};');
writeFileSync(
  join(fixtureRoot, 'lib', 'tsconfig.json'),
  '{"compilerOptions":{"composite":true}}',
);
// Target dạng thư mục có index file.
mkdirSync(join(fixtureRoot, 'pkg'), { recursive: true });
writeFileSync(join(fixtureRoot, 'pkg', 'index.d.ts'), 'export {};');
// Thư mục tồn tại nhưng không có index nào — target paths hỏng theo
// resolution, nhưng vẫn là entry files/include/exclude hợp lệ.
mkdirSync(join(fixtureRoot, 'dir-without-index'), { recursive: true });
// Thư mục chứa tsconfig.json — target references dạng thư mục hợp lệ.
mkdirSync(join(fixtureRoot, 'solution-dir'), { recursive: true });
writeFileSync(
  join(fixtureRoot, 'solution-dir', 'tsconfig.json'),
  '{"compilerOptions":{"composite":true}}',
);
// Thư mục chứa tsconfig output generated — bị ignoreReferences bỏ qua.
mkdirSync(join(fixtureRoot, 'proj', '.nuxt'), { recursive: true });
writeFileSync(
  join(fixtureRoot, 'proj', '.nuxt', 'tsconfig.app.json'),
  '{"compilerOptions":{"composite":true}}',
);
// Thư mục chứa tsconfig của test case (file này rule không đọc).
mkdirSync(join(fixtureRoot, 'proj'), { recursive: true });
writeFileSync(join(fixtureRoot, 'proj', 'vitest.config.mts'), 'export {};');

afterAll(() => {
  rmSync(fixtureRoot, { recursive: true, force: true });
});

const tsconfig = () => join(fixtureRoot, 'proj', 'tsconfig.lib.json');

const ruleTester = new RuleTester({
  languageOptions: { parser: jsoncParser },
});

ruleTester.run('targets-exist', rule, {
  valid: [
    {
      name: 'accepts a paths alias pointing at an existing file',
      code: '{"compilerOptions":{"paths":{"@scope/demo":["../lib/src/index.ts"]}}}',
      filename: tsconfig(),
    },
    {
      name: 'accepts a paths alias pointing at a directory with an index file',
      code: '{"compilerOptions":{"paths":{"@scope/demo":["../pkg"]}}}',
      filename: tsconfig(),
    },
    {
      name: 'accepts a paths alias whose second candidate exists after a dead first',
      code: '{"compilerOptions":{"paths":{"@scope/demo":["../missing.ts","../lib/src/index.ts"]}}}',
      filename: tsconfig(),
    },
    {
      name: 'accepts a wildcard paths alias because a pattern cannot be stat-checked',
      code: '{"compilerOptions":{"paths":{"@scope/*":["../missing/thing"]}}}',
      filename: tsconfig(),
    },
    {
      name: 'accepts a paths alias with a non-string target because tsc owns it',
      code: '{"compilerOptions":{"paths":{"@scope/demo":[123]}}}',
      filename: tsconfig(),
    },
    {
      name: 'accepts a tsconfig without a paths section',
      code: '{"compilerOptions":{"strict":true}}',
      filename: tsconfig(),
    },
    {
      name: 'accepts missing include and exclude literals because the workspace template lists optional candidates',
      code: '{"include":["../dir-without-index","missing-literal.ts"],"exclude":["also-gone.ts"]}',
      filename: tsconfig(),
    },
    {
      name: 'accepts a files entry with a non-string element because tsc owns it',
      code: '{"files":[123]}',
      filename: tsconfig(),
    },
    {
      name: 'accepts a references entry with a non-string path because tsc owns it',
      code: '{"references":[{"path":123}]}',
      filename: tsconfig(),
    },
    {
      name: 'accepts a references entry with an absolute path because tsc owns its semantics',
      code: '{"references":[{"path":"/nowhere/gone.json"}]}',
      filename: tsconfig(),
    },
    {
      name: 'accepts a references entry pointing at an existing tsconfig file',
      code: '{"references":[{"path":"../lib/tsconfig.json"}]}',
      filename: tsconfig(),
    },
    {
      name: 'accepts a files entry pointing at an existing file',
      code: '{"files":["../lib/src/index.ts"]}',
      filename: tsconfig(),
    },
    {
      name: 'accepts empty files and include arrays because solution-style tsconfigs use them',
      code: '{"files":[],"include":[]}',
      filename: tsconfig(),
    },
    {
      name: 'accepts glob entries with missing targets because patterns cannot be stat-checked',
      code: '{"include":["src/**/*.ts","missing-dir/**/*.cts"],"exclude":["gone/*.mts"]}',
      filename: tsconfig(),
    },
    {
      name: 'accepts a references entry pointing at a directory containing a tsconfig.json',
      code: '{"references":[{"path":"../solution-dir"}]}',
      filename: tsconfig(),
    },
    {
      name: 'accepts a references entry matched by ignoredReferences',
      code: '{"references":[{"path":"./.nuxt/tsconfig.app.json"}]}',
      options: [{ ignoredReferences: ['/.nuxt/'] }],
      filename: tsconfig(),
    },
  ],
  invalid: [
    {
      name: 'reports a paths alias whose only target file is missing',
      code: '{"compilerOptions":{"paths":{"@scope/missing":["../missing/index.ts"]}}}',
      filename: tsconfig(),
      errors: [
        { messageId: 'missingPathsTarget', data: { alias: '@scope/missing' } },
      ],
    },
    {
      name: 'reports a paths alias when every candidate is missing',
      code: '{"compilerOptions":{"paths":{"@scope/missing":["../a.ts","../b.ts"]}}}',
      filename: tsconfig(),
      errors: [
        { messageId: 'missingPathsTarget', data: { alias: '@scope/missing' } },
      ],
    },
    {
      name: 'reports a paths alias pointing at a directory without any index file',
      code: '{"compilerOptions":{"paths":{"@scope/demo":["../dir-without-index"]}}}',
      filename: tsconfig(),
      errors: [
        { messageId: 'missingPathsTarget', data: { alias: '@scope/demo' } },
      ],
    },
    {
      name: 'reports a paths alias with an empty candidate list',
      code: '{"compilerOptions":{"paths":{"@scope/missing":[]}}}',
      filename: tsconfig(),
      errors: [
        { messageId: 'missingPathsTarget', data: { alias: '@scope/missing' } },
      ],
    },
    {
      name: 'reports a paths alias with an empty-string target',
      code: '{"compilerOptions":{"paths":{"@scope/missing":[""]}}}',
      filename: tsconfig(),
      errors: [
        { messageId: 'missingPathsTarget', data: { alias: '@scope/missing' } },
      ],
    },
    {
      name: 'rejects duplicate compilerOptions keys and validates the last one',
      code: '{"compilerOptions":{"paths":{"@scope/demo":["../lib/src/index.ts"]}},"compilerOptions":{"paths":{"@scope/missing":["../missing.ts"]}}}',
      filename: tsconfig(),
      errors: [
        { messageId: 'duplicateKey', data: { key: 'compilerOptions' } },
        {
          messageId: 'missingPathsTarget',
          data: { alias: '@scope/missing' },
        },
      ],
    },
    {
      name: 'reports a non-glob files entry that does not exist',
      code: '{"files":["../lib/src/index.ts","gone.ts"]}',
      filename: tsconfig(),
      errors: [
        {
          messageId: 'missingEntry',
          data: { section: 'files', entry: 'gone.ts' },
        },
      ],
    },
    {
      name: 'reports a references entry pointing at a directory without a tsconfig.json',
      code: '{"references":[{"path":"../dir-without-index"}]}',
      filename: tsconfig(),
      errors: [
        {
          messageId: 'missingReference',
          data: { entry: '../dir-without-index' },
        },
      ],
    },
    {
      name: 'reports a references entry pointing at a missing file',
      code: '{"references":[{"path":"./gone.json"}]}',
      filename: tsconfig(),
      errors: [
        {
          messageId: 'missingReference',
          data: { entry: './gone.json' },
        },
      ],
    },
  ],
});
