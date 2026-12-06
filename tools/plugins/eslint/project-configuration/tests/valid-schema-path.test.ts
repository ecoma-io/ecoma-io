import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll } from 'vitest';
import { RuleTester } from 'eslint';
import * as jsoncParser from 'jsonc-eslint-parser';
import rule from '../src/rules/valid-schema-path';

// Fixture tạm: file schema THẬT trên đĩa vì rule kiểm tra bằng existsSync.
// Tạo ở module scope vì danh sách test case cần path NGAY lúc định nghĩa
// (beforeAll chạy sau khi mảng valid/invalid đã được build).
const fixtureRoot = mkdtempSync(join(tmpdir(), 'valid-schema-path-'));
// depth-1: ../schemas/... ; depth-3: ../a/b/schema.json
mkdirSync(join(fixtureRoot, 'schemas'), { recursive: true });
writeFileSync(join(fixtureRoot, 'schemas', 'project-schema.json'), '{}');
mkdirSync(join(fixtureRoot, 'a', 'b'), { recursive: true });
writeFileSync(join(fixtureRoot, 'a', 'b', 'schema.json'), '{}');
// Thư mục chứa project.json của các test case (file này rule không đọc).
mkdirSync(join(fixtureRoot, 'proj'), { recursive: true });

afterAll(() => {
  rmSync(fixtureRoot, { recursive: true, force: true });
});

const projectJson = () => join(fixtureRoot, 'proj', 'project.json');

const ruleTester = new RuleTester({
  languageOptions: { parser: jsoncParser },
});

ruleTester.run('valid-schema-path', rule, {
  valid: [
    {
      name: 'accepts a depth-1 relative schema path pointing at a real file',
      code: '{"$schema":"../schemas/project-schema.json","name":"demo"}',
      filename: projectJson(),
    },
    {
      name: 'accepts a depth-3 relative schema path pointing at a real file',
      code: '{"$schema":"../a/b/schema.json"}',
      filename: projectJson(),
    },
    {
      name: 'accepts an absolute schema path',
      code: `{"$schema":"${join(fixtureRoot, 'schemas', 'project-schema.json')}"}`,
      filename: projectJson(),
    },
    {
      name: 'accepts a URL schema value',
      code: '{"$schema":"https://json.schemastore.org/nx"}',
      filename: projectJson(),
    },
    {
      name: 'accepts a configuration without a schema property',
      code: '{"name":"demo"}',
      filename: projectJson(),
    },
    {
      name: 'accepts a non-string schema value',
      code: '{"$schema":123}',
      filename: projectJson(),
    },
  ],
  invalid: [
    {
      name: 'reports a relative path one ../ too deep',
      code: '{"$schema":"../../schemas/project-schema.json"}',
      filename: projectJson(),
      errors: [
        {
          message: `The "$schema" path "${resolve(
            fixtureRoot,
            '..',
            'schemas',
            'project-schema.json',
          )}" does not resolve to an existing file relative to this project.json.`,
        },
      ],
    },
    {
      name: 'reports a typo in the schema filename',
      code: '{"$schema":"../schemas/project-schema.json.bak"}',
      filename: projectJson(),
      errors: [
        {
          message: `The "$schema" path "${resolve(
            fixtureRoot,
            'schemas',
            'project-schema.json.bak',
          )}" does not resolve to an existing file relative to this project.json.`,
        },
      ],
    },
    {
      name: 'rejects duplicate $schema keys and validates the last occurrence',
      code: '{"$schema":"../schemas/project-schema.json","$schema":"../schemas/missing.json"}',
      filename: projectJson(),
      errors: [
        { messageId: 'duplicateKey', data: { key: '$schema' } },
        {
          message: `The "$schema" path "${resolve(
            fixtureRoot,
            'schemas',
            'missing.json',
          )}" does not resolve to an existing file relative to this project.json.`,
        },
      ],
    },
    {
      name: 'rejects an empty $schema string',
      code: '{"$schema":""}',
      filename: projectJson(),
      errors: [{ messageId: 'emptySchema' }],
    },
  ],
});
