import { RuleTester } from 'eslint';
import * as jsoncParser from 'jsonc-eslint-parser';
import rule from './valid-metadata';

const ruleTester = new RuleTester({
  languageOptions: { parser: jsoncParser },
});

const atLimit = 'a'.repeat(120);
const overLimit = 'a'.repeat(121);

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
      name: `accepts every field at the ${atLimit.length}-character limit`,
      code: `{"metadata":{"description":"${atLimit}","purpose":"${atLimit}","responsibilities":["${atLimit}"],"nonResponsibilities":["${atLimit}"]}}`,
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
    {
      name: 'rejects duplicate metadata keys and validates the last occurrence',
      code: '{"metadata":{"description":"d","purpose":"p","responsibilities":["r"],"nonResponsibilities":["n"]},"metadata":"oops"}',
      errors: [
        { messageId: 'duplicateKey', data: { key: 'metadata' } },
        { messageId: 'metadataNotObject' },
      ],
    },
    {
      name: 'reports a shadowed metadata key even when the last occurrence is valid',
      code: '{"metadata":"oops","metadata":{"description":"d","purpose":"p","responsibilities":["r"],"nonResponsibilities":["n"]}}',
      errors: [{ messageId: 'duplicateKey', data: { key: 'metadata' } }],
    },
    {
      name: 'rejects a duplicate field key and validates the last value',
      code: '{"metadata":{"description":"d","description":"   ","purpose":"p","responsibilities":["r"],"nonResponsibilities":["n"]}}',
      errors: [
        { messageId: 'duplicateKey', data: { key: 'description' } },
        { messageId: 'emptyStringField', data: { field: 'description' } },
      ],
    },
    {
      name: 'rejects an over-limit description',
      code: `{"metadata":{"description":"${overLimit}","purpose":"p","responsibilities":["r"],"nonResponsibilities":["n"]}}`,
      errors: [
        {
          messageId: 'tooLongField',
          data: { field: 'description', max: 120, length: overLimit.length },
        },
      ],
    },
    {
      name: 'rejects an over-limit purpose',
      code: `{"metadata":{"description":"d","purpose":"${overLimit}","responsibilities":["r"],"nonResponsibilities":["n"]}}`,
      errors: [
        {
          messageId: 'tooLongField',
          data: { field: 'purpose', max: 120, length: overLimit.length },
        },
      ],
    },
    {
      name: 'rejects an over-limit responsibilities item',
      code: `{"metadata":{"description":"d","purpose":"p","responsibilities":["${overLimit}"],"nonResponsibilities":["n"]}}`,
      errors: [
        {
          messageId: 'tooLongItem',
          data: {
            field: 'responsibilities',
            max: 120,
            length: overLimit.length,
          },
        },
      ],
    },
    {
      name: 'rejects an over-limit nonResponsibilities item',
      code: `{"metadata":{"description":"d","purpose":"p","responsibilities":["r"],"nonResponsibilities":["${overLimit}"]}}`,
      errors: [
        {
          messageId: 'tooLongItem',
          data: {
            field: 'nonResponsibilities',
            max: 120,
            length: overLimit.length,
          },
        },
      ],
    },
    {
      name: 'reports one error for a whitespace-only over-limit array item',
      code: `{"metadata":{"description":"d","purpose":"p","responsibilities":["${' '.repeat(overLimit.length)}"],"nonResponsibilities":["n"]}}`,
      errors: [
        { messageId: 'notStringItem', data: { field: 'responsibilities' } },
      ],
    },
  ],
});
