import { createRequire } from 'node:module';

import type { Parser, Plugin, SupportOptions } from 'prettier';

import { sortPackageJson } from './sort.ts';

/**
 * Prettier plugin sắp xếp thứ tự các trường trong package.json khi format.
 *
 * Plugin cài `preprocess` lên parser `json-stringify` (parser mà prettier
 * chọn sẵn cho file có tên `package.json`), nên việc sort diễn ra trước khi
 * prettier in lại JSON. `testPath` giới hạn đúng file `package.json`, không
 * chạm vào các JSON khác như package-lock.json. Logic sort nằm trong
 * ./sort.ts; thứ tự có thể đổi qua option `packageSortOrder`.
 */

// prettier/parser-babel là CJS và Node không nhận diện được named export
// `parsers` khi import bằng ESM, nên lấy module.exports qua require
const require = createRequire(import.meta.url);
const babelParsers = (
  require('prettier/parser-babel') as {
    parsers?: Record<string, Parser | undefined>;
  }
).parsers;

const jsonParser = babelParsers?.['json-stringify'];
if (!jsonParser) {
  throw new Error(
    'prettier/parser-babel does not export the json-stringify parser',
  );
}

/**
 * @returns True khi path là đúng file `package.json` (đúng chính tả, kết thúc
 * path), để không chạm vào các JSON khác như package-lock.json.
 */
export function testPath(path: string | undefined): boolean {
  return /(^|\\|\/)package\.json$/.test(path ?? '');
}

export const parsers: Plugin['parsers'] = {
  'json-stringify': {
    ...jsonParser,
    preprocess(text, options) {
      const base = jsonParser.preprocess?.(text, options) ?? text;
      // Kiểu của prettier cho phép preprocess async; parser babel JSON chạy
      // sync trong thực tế, nên Promise được đưa thẳng qua không sort
      if (typeof base !== 'string') {
        return base;
      }
      const { packageSortOrder } = options as {
        packageSortOrder?: readonly string[];
      };
      const sortOptions =
        packageSortOrder && packageSortOrder.length !== 0
          ? { sortOrder: packageSortOrder }
          : undefined;

      if (!testPath(options.filepath)) {
        return base;
      }
      try {
        return sortPackageJson(base, sortOptions);
      } catch (error) {
        // SyntaxError là JSON.parse từ chối JSONC: trả nguyên văn để parser
        // gốc của prettier quyết định; lỗi khác là regression trong sort và
        // phải lan truyền thay vì im lặng bỏ sort
        if (!(error instanceof SyntaxError)) {
          throw error;
        }
        return base;
      }
    },
  },
};

export const options: SupportOptions = {
  packageSortOrder: {
    category: 'Global',
    type: 'string',
    array: true,
    default: [{ value: [] }],
    description: 'Custom ordering array',
  },
};

export const plugin: Plugin = { parsers, options };
export default plugin;
