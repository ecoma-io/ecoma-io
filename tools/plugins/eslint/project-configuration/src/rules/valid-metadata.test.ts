import { RuleTester } from 'eslint';
import * as jsoncParser from 'jsonc-eslint-parser';
import rule from './valid-metadata';

const ruleTester = new RuleTester({
  languageOptions: { parser: jsoncParser },
});

ruleTester.run('valid-metadata', rule, {
  valid: [
    {
      name: 'accepts a project configuration with every required field',
      code: '{"name":"demo","metadata":{"description":"A demo project","purpose":"To demo metadata validation","responsibilities":["Owns the demo"],"nonResponsibilities":["It is not a real app"]}}',
    },
    {
      name: 'accepts required fields regardless of key order',
      code: '{"metadata":{"nonResponsibilities":["Not a library"],"responsibilities":["Owns the demo"],"purpose":"To demo metadata validation","description":"Serves requests","other":1}}',
    },
    {
      name: 'accepts an array item that is non-empty',
      code: '{"metadata":{"description":"A demo project","purpose":"To demo metadata validation","responsibilities":["Owns the demo"],"nonResponsibilities":["It is not a real app"]}}',
    },
    {
      name: 'ignores a non-object root value',
      code: '["demo"]',
    },
  ],
  invalid: [
    {
      name: 'rejects a configuration without a metadata object',
      code: '{"name":"demo","targets":{}}',
      errors: [{ messageId: 'missingMetadata' }],
    },
    {
      name: 'rejects a non-object metadata value',
      code: '{"metadata":"demo project"}',
      errors: [{ messageId: 'metadataNotObject' }],
    },
    {
      name: 'reports every missing field',
      code: '{"metadata":{"owners":["team"]}}',
      errors: [
        { messageId: 'missingField', data: { field: 'description' } },
        { messageId: 'missingField', data: { field: 'purpose' } },
        { messageId: 'missingField', data: { field: 'responsibilities' } },
        { messageId: 'missingField', data: { field: 'nonResponsibilities' } },
      ],
    },
    {
      name: 'rejects a non-string description',
      code: '{"metadata":{"description":42,"purpose":"p","responsibilities":["r"],"nonResponsibilities":["n"]}}',
      errors: [{ messageId: 'notStringField', data: { field: 'description' } }],
    },
    {
      name: 'rejects a whitespace-only purpose',
      code: '{"metadata":{"description":"d","purpose":"   ","responsibilities":["r"],"nonResponsibilities":["n"]}}',
      errors: [{ messageId: 'emptyStringField', data: { field: 'purpose' } }],
    },
    {
      name: 'rejects an empty description',
      code: '{"metadata":{"description":"","purpose":"p","responsibilities":["r"],"nonResponsibilities":["n"]}}',
      errors: [
        { messageId: 'emptyStringField', data: { field: 'description' } },
      ],
    },
    {
      name: 'rejects a non-array responsibilities',
      code: '{"metadata":{"description":"d","purpose":"p","responsibilities":"Owns the demo","nonResponsibilities":["n"]}}',
      errors: [
        { messageId: 'notArrayField', data: { field: 'responsibilities' } },
      ],
    },
    {
      name: 'rejects an empty nonResponsibilities array',
      code: '{"metadata":{"description":"d","purpose":"p","responsibilities":["r"],"nonResponsibilities":[]}}',
      errors: [
        {
          messageId: 'emptyArrayField',
          data: { field: 'nonResponsibilities' },
        },
      ],
    },
    {
      name: 'rejects a non-string array item',
      code: '{"metadata":{"description":"d","purpose":"p","responsibilities":[42],"nonResponsibilities":["n"]}}',
      errors: [
        { messageId: 'notStringItem', data: { field: 'responsibilities' } },
      ],
    },
    {
      name: 'rejects an empty string array item',
      code: '{"metadata":{"description":"d","purpose":"p","responsibilities":["r"],"nonResponsibilities":["  "]}}',
      errors: [
        { messageId: 'notStringItem', data: { field: 'nonResponsibilities' } },
      ],
    },
    {
      name: 'reports at the value node for a non-string description',
      code: '{"metadata":{"description":true,"purpose":"p","responsibilities":["r"],"nonResponsibilities":["n"]}}',
      errors: [
        {
          messageId: 'notStringField',
          data: { field: 'description' },
          line: 1,
          column: 28,
        },
      ],
    },
    {
      name: 'ignores numeric keys when looking for metadata',
      code: '{"123":"demo"}',
      errors: [{ messageId: 'missingMetadata' }],
    },
  ],
});
