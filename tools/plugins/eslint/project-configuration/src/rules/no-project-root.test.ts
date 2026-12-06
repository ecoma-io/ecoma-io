import { RuleTester } from 'eslint';
import * as jsoncParser from 'jsonc-eslint-parser';
import rule from './no-project-root';

const ruleTester = new RuleTester({
  languageOptions: { parser: jsoncParser },
});

ruleTester.run('no-project-root', rule, {
  valid: [
    {
      name: 'accepts a configuration without a root property',
      code: '{"name":"demo","targets":{}}',
    },
    {
      name: 'ignores a sourceRoot property',
      code: '{"name":"demo","sourceRoot":"demo/src"}',
    },
    {
      name: 'ignores a nested root property',
      code: '{"metadata":{"root":"not-a-project-root","description":"x"}}',
    },
  ],
  invalid: [
    {
      name: 'removes a root property declared first',
      code: '{\n  "root": "apps/demo",\n  "name": "demo"\n}\n',
      output: '{\n  "name": "demo"\n}\n',
      errors: [{ messageId: 'noProjectRoot' }],
    },
    {
      name: 'removes a root property declared last',
      code: '{\n  "name": "demo",\n  "root": "apps/demo"\n}\n',
      output: '{\n  "name": "demo"\n}\n',
      errors: [{ messageId: 'noProjectRoot' }],
    },
    {
      name: 'removes the only property and keeps the object',
      code: '{"root":"apps/demo"}',
      output: '{}',
      errors: [{ messageId: 'noProjectRoot' }],
    },
    {
      name: 'removes root while keeping sourceRoot untouched',
      code: '{"root":"apps/demo","sourceRoot":"demo/src"}',
      output: '{"sourceRoot":"demo/src"}',
      errors: [{ messageId: 'noProjectRoot' }],
    },
    {
      name: 'keeps the other properties valid after removal',
      code: '{"name":"demo","root":"apps/demo","targets":{"build":{}}}',
      output: '{"name":"demo","targets":{"build":{}}}',
      errors: [{ messageId: 'noProjectRoot' }],
    },
    {
      // Both root fixes claim the comma between the two properties, so one
      // autofix pass applies only the first fix; `eslint --fix` re-lints and
      // removes the remaining root on the next pass.
      name: 'flags duplicate root keys and removes one root per autofix pass',
      code: '{"name":"demo","root":"apps/a","root":"apps/b"}',
      output: '{"name":"demo","root":"apps/b"}',
      errors: [
        { messageId: 'duplicateKey', data: { key: 'root' } },
        { messageId: 'noProjectRoot' },
        { messageId: 'noProjectRoot' },
      ],
    },
  ],
});
