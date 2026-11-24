import type { Rule } from 'eslint';
import type { AST } from 'jsonc-eslint-parser';

function propertyName(prop: AST.JSONProperty): string | null {
  if (prop.key.type === 'JSONIdentifier') return prop.key.name;
  return typeof prop.key.value === 'string' ? prop.key.value : null;
}

function findProperty(
  object: AST.JSONObjectExpression,
  name: string,
): AST.JSONProperty | undefined {
  return object.properties.find((prop) => propertyName(prop) === name);
}

type FieldKind = 'string' | 'stringArray';

const REQUIRED_FIELDS: ReadonlyArray<{ name: string; kind: FieldKind }> = [
  { name: 'description', kind: 'string' },
  { name: 'purpose', kind: 'string' },
  { name: 'responsibilities', kind: 'stringArray' },
  { name: 'nonResponsibilities', kind: 'stringArray' },
];

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require every project configuration file to declare a metadata object with a non-empty description, purpose, responsibilities and nonResponsibilities.',
    },
    schema: [],
    messages: {
      missingMetadata: 'Root must have a "metadata" object.',
      metadataNotObject: '"metadata" must be an object.',
      missingField: '"metadata" must have a "{{field}}" property.',
      notStringField: '"metadata.{{field}}" must be a string.',
      emptyStringField: '"metadata.{{field}}" must be a non-empty string.',
      notArrayField: '"metadata.{{field}}" must be an array of strings.',
      emptyArrayField:
        '"metadata.{{field}}" must be a non-empty array of strings.',
      notStringItem:
        '"metadata.{{field}}" must contain only non-empty strings.',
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

    const metadataProp = findProperty(root, 'metadata');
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
      const prop = findProperty(metadata, field.name);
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
        }
      }
    }
    return {};
  },
};

export default rule;
