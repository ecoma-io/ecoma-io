import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import type { Rule } from 'eslint';
import type { AST } from 'jsonc-eslint-parser';
import { lastProperty } from '../property-lookup';

// no-invalid của json-schema-validator bỏ qua $schema nên path hỏng không ai
// phát hiện; rule này lấp khoảng trống đó. Cam kết cốt lõi: TUYỆT ĐỐI không
// ném exception.
const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require a relative "$schema" value to resolve to an existing file relative to the project.json.',
    },
    schema: [],
    messages: {
      duplicateKey:
        'Duplicate key "{{key}}" — the last occurrence wins in JSON.parse',
      emptySchema:
        'The "$schema" value must not be an empty string: it resolves to the directory containing this project.json, not a schema file.',
      missingSchemaFile:
        'The "$schema" path "{{ resolved }}" does not resolve to an existing file relative to this project.json.',
    },
  },
  create(context) {
    const program = context.sourceCode.ast as unknown as AST.JSONProgram;
    // Cast từ `unknown`: body có thể rỗng ở runtime nên khai báo undefined-bility
    // thật thay vì tin kiểu tuple của parser.
    const statement = program.body[0] as
      AST.JSONExpressionStatement | undefined;
    if (statement?.type !== 'JSONExpressionStatement') return {};
    const root = statement.expression;
    if (root.type !== 'JSONObjectExpression') return {};

    const schemaProp = lastProperty(context, root, '$schema');
    if (!schemaProp) return {};
    const value = schemaProp.value;
    if (value.type !== 'JSONLiteral' || typeof value.value !== 'string') {
      return {};
    }

    const raw = value.value;
    if (raw === '') {
      context.report({ node: value, messageId: 'emptySchema' });
      return {};
    }
    // URL scheme và absolute path là hình thức hợp lệ của $schema, chỉ kiểm
    // relative path. JSON hỏng là việc của parser/no-invalid, không phải rule.
    if (isAbsolute(raw) || raw.includes('://')) return {};

    // Resolve từ thư mục chứa project.json (context.filename), độc lập cwd.
    // existsSync trả false khi fs lỗi, nên một lỗi fs không giết ESLint run.
    const resolved = resolve(dirname(context.filename), raw);
    if (!existsSync(resolved)) {
      context.report({
        node: value,
        messageId: 'missingSchemaFile',
        data: { resolved },
      });
    }
    return {};
  },
};

export default rule;
