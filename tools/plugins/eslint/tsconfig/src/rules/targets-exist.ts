import { existsSync, statSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import type { Rule } from 'eslint';
import type { AST } from 'jsonc-eslint-parser';
import { lastProperty } from '../property-lookup';

// TS resolve paths candidate thư mục bằng index file (moduleResolution
// bundler không có extension probing mặc định cho thư mục), nên thư mục
// không có index nào tính là target hỏng.
const INDEX_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.d.ts',
  '.js',
  '.mjs',
  '.cjs',
];

// Cam kết cốt lõi như valid-schema-path: TUYỆT ĐỐI không ném exception —
// tsconfig dở dang giữa lúc sửa không được giết ESLint run.

// Đủ để tính là target của files/include/exclude và references: file hoặc
// thư mục tồn tại. Absolute path và URL là hình thức hợp lệ mà rule này
// không có quyền phán; tsc (TS5090) mới là chủ shaped semantics của chúng.
function segmentExists(fromDir: string, raw: string): boolean {
  if (raw === '') return false;
  if (isAbsolute(raw) || raw.includes('://')) return true;
  try {
    statSync(resolve(fromDir, raw));
    return true;
  } catch {
    return false;
  }
}

// Target của paths phải resolve được như một module: file, hoặc thư mục
// có index file.
function moduleTargetResolves(fromDir: string, raw: string): boolean {
  if (raw === '') return false;
  if (isAbsolute(raw) || raw.includes('://')) return true;
  let stat;
  try {
    stat = statSync(resolve(fromDir, raw));
  } catch {
    return false;
  }
  if (stat.isFile()) return true;
  if (!stat.isDirectory()) return false;
  return INDEX_EXTENSIONS.some((ext) =>
    existsSync(resolve(fromDir, raw, `index${ext}`)),
  );
}

function aliasName(prop: AST.JSONProperty): string | null {
  if (prop.key.type === 'JSONIdentifier') return prop.key.name;
  return typeof prop.key.value === 'string' ? prop.key.value : null;
}

const rule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require tsconfig targets to exist: compilerOptions.paths aliases, non-glob files entries, and references[].path.',
    },
    schema: [
      {
        type: 'object',
        properties: {
          ignoredReferences: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Skip references whose resolved path contains one of these substrings; for generated tsconfig outputs such as .nuxt that are absent on a fresh clone.',
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      duplicateKey:
        'Duplicate key "{{key}}" — the last occurrence wins in JSON.parse',
      missingPathsTarget:
        'No target of paths alias "{{alias}}" resolves to an existing file relative to this tsconfig.',
      missingEntry:
        'Non-glob entry "{{entry}}" in "{{section}}" does not exist relative to this tsconfig.',
      missingReference:
        'The reference path "{{entry}}" does not resolve to an existing tsconfig file (or a directory containing one) relative to this tsconfig.',
    },
  },
  create(context) {
    const program = context.sourceCode.ast as unknown as AST.JSONProgram;
    const statement = program.body[0] as
      AST.JSONExpressionStatement | undefined;
    if (statement?.type !== 'JSONExpressionStatement') return {};
    const root = statement.expression;
    if (root.type !== 'JSONObjectExpression') return {};
    const fromDir = dirname(context.filename);
    const { ignoredReferences = [] } = (context.options[0] ?? {}) as {
      ignoredReferences?: string[];
    };

    // include/exclude được bỏ qua cố ý: template của workspace cố tình liệt
    // kê candidate tuỳ chọn (vite.config.*, vitest.config.*, index.ts) mà
    // nhiều project không có — entry thiếu là no-op có chủ đích của TS, check
    // ở đây chỉ sinh noise. `files` là danh sách file tường minh nên vẫn check.
    // Entry chứa wildcard (* hoặc ?) là glob template không stat được; entry
    // không phải string literal là config hỏng ở tầng khác — tsc mới phán.
    // Mảng rỗng là solution-style hợp lệ.
    for (const section of ['files'] as const) {
      const prop = lastProperty(context, root, section);
      if (prop?.value.type !== 'JSONArrayExpression') continue;
      for (const el of prop.value.elements) {
        if (el?.type !== 'JSONLiteral' || typeof el.value !== 'string') {
          continue;
        }
        const entry = el.value;
        if (entry.includes('*') || entry.includes('?')) continue;
        if (!segmentExists(fromDir, entry)) {
          context.report({
            node: el,
            messageId: 'missingEntry',
            data: { section, entry },
          });
        }
      }
    }

    const references = lastProperty(context, root, 'references');
    if (references?.value.type === 'JSONArrayExpression') {
      for (const el of references.value.elements) {
        if (el?.type !== 'JSONObjectExpression') continue;
        const pathProp = lastProperty(context, el, 'path');
        if (
          pathProp?.value.type !== 'JSONLiteral' ||
          typeof pathProp.value.value !== 'string'
        ) {
          continue;
        }
        const entry = pathProp.value.value;
        if (entry === '' || isAbsolute(entry) || entry.includes('://')) {
          continue;
        }
        const resolved = resolve(fromDir, entry);
        if (ignoredReferences.some((frag) => resolved.includes(frag))) {
          continue;
        }
        let stat;
        try {
          stat = statSync(resolved);
        } catch {
          stat = undefined;
        }
        if (stat?.isDirectory()) {
          if (existsSync(resolve(resolved, 'tsconfig.json'))) continue;
        } else if (stat?.isFile()) {
          continue;
        }
        context.report({
          node: pathProp,
          messageId: 'missingReference',
          data: { entry },
        });
      }
    }

    const compilerOptions = lastProperty(context, root, 'compilerOptions');
    if (compilerOptions?.value.type !== 'JSONObjectExpression') return {};

    const paths = lastProperty(context, compilerOptions.value, 'paths');
    if (paths?.value.type !== 'JSONObjectExpression') return {};

    for (const prop of paths.value.properties) {
      const alias = aliasName(prop);
      // Wildcard pattern (* và ?) là template không stat được trên fs.
      if (alias === null || alias.includes('*')) continue;
      if (prop.value.type !== 'JSONArrayExpression') continue;

      const targets = prop.value.elements;
      if (
        !targets.every(
          (el) => el?.type === 'JSONLiteral' && typeof el.value === 'string',
        )
      ) {
        continue;
      }
      const missing = !targets.some((el) =>
        moduleTargetResolves(fromDir, el.value),
      );
      if (missing) {
        context.report({
          node: prop,
          messageId: 'missingPathsTarget',
          data: { alias },
        });
      }
    }
    return {};
  },
};

export default rule;
