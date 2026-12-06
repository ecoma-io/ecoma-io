import type { Rule } from 'eslint';
import type { AST } from 'jsonc-eslint-parser';
import { lastProperty } from '../property-lookup';

type FieldKind = 'string' | 'stringArray';

const REQUIRED_FIELDS: ReadonlyArray<{ name: string; kind: FieldKind }> = [
  { name: 'description', kind: 'string' },
  { name: 'purpose', kind: 'string' },
  { name: 'responsibilities', kind: 'stringArray' },
  { name: 'nonResponsibilities', kind: 'stringArray' },
];

const MAX_METADATA_LENGTH = 120;

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require every project configuration file to declare a metadata object with a non-empty description, purpose, responsibilities and nonResponsibilities, each at most 120 characters.',
    },
    schema: [],
    messages: {
      duplicateKey:
        'Duplicate key "{{key}}" — the last occurrence wins in JSON.parse',
      missingMetadata: 'Root must have a "metadata" object.',
      metadataNotObject: '"metadata" must be an object.',
      missingField: '"metadata" must have a "{{field}}" property.',
      notStringField: '"metadata.{{field}}" must be a string.',
      emptyStringField: '"metadata.{{field}}" must be a non-empty string.',
      tooLongField:
        '"metadata.{{field}}" must be at most {{max}} characters, got {{length}}.',
      notArrayField: '"metadata.{{field}}" must be an array of strings.',
      emptyArrayField:
        '"metadata.{{field}}" must be a non-empty array of strings.',
      notStringItem:
        '"metadata.{{field}}" must contain only non-empty strings.',
      tooLongItem:
        '"metadata.{{field}}" must contain only strings of at most {{max}} characters, got {{length}}.',
    },
  },
  create(context) {
    // jsonc-eslint-parser produces a JSONProgram, not a standard ESTree Program.
    const program = context.sourceCode.ast as unknown as AST.JSONProgram;
    // Cast từ `unknown`: body có thể rỗng ở runtime nên khai báo undefined-bility
    // thật thay vì tin kiểu tuple của parser.
    const statement = program.body[0] as
      AST.JSONExpressionStatement | undefined;
    if (statement?.type !== 'JSONExpressionStatement') return {};
    const root = statement.expression;
    if (root.type !== 'JSONObjectExpression') return {};

    const metadataProp = lastProperty(context, root, 'metadata');
    if (!metadataProp) {
      context.report({ node: root, messageId: 'missingMetadata' });
      return {};
    }

    const metadata = metadataProp.value;
    if (metadata.type !== 'JSONObjectExpression') {
      context.report({ node: metadata, messageId: 'metadataNotObject' });
      return {};
    }

    for (const field of REQUIRED_FIELDS) {
      const prop = lastProperty(context, metadata, field.name);
      if (!prop) {
        context.report({
          node: metadata,
          messageId: 'missingField',
          data: { field: field.name },
        });
        continue;
      }

      const value = prop.value;
      if (field.kind === 'string') {
        const text = value.type === 'JSONLiteral' ? value.value : undefined;
        if (typeof text !== 'string') {
          context.report({
            node: value,
            messageId: 'notStringField',
            data: { field: field.name },
          });
        } else if (text.trim() === '') {
          context.report({
            node: value,
            messageId: 'emptyStringField',
            data: { field: field.name },
          });
        } else if (text.length > MAX_METADATA_LENGTH) {
          context.report({
            node: value,
            messageId: 'tooLongField',
            data: {
              field: field.name,
              max: MAX_METADATA_LENGTH,
              length: text.length,
            },
          });
        }
        continue;
      }

      if (value.type !== 'JSONArrayExpression') {
        context.report({
          node: value,
          messageId: 'notArrayField',
          data: { field: field.name },
        });
        continue;
      }
      if (value.elements.length === 0) {
        context.report({
          node: value,
          messageId: 'emptyArrayField',
          data: { field: field.name },
        });
        continue;
      }
      for (const element of value.elements) {
        if (!element) continue;
        const item = element.type === 'JSONLiteral' ? element.value : undefined;
        if (typeof item !== 'string' || item.trim() === '') {
          context.report({
            node: element,
            messageId: 'notStringItem',
            data: { field: field.name },
          });
        } else if (item.length > MAX_METADATA_LENGTH) {
          context.report({
            node: element,
            messageId: 'tooLongItem',
            data: {
              field: field.name,
              max: MAX_METADATA_LENGTH,
              length: item.length,
            },
          });
        }
      }
    }
    return {};
  },
};

export default rule;
