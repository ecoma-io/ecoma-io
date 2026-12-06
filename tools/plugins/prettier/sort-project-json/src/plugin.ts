import { createRequire } from 'node:module';

import type { Parser, Plugin } from 'prettier';

import { sortProjectJson } from './sort.ts';

/**
 * Prettier plugin sắp xếp thứ tự các trường trong Nx project.json khi format.
 *
 * Plugin cài `preprocess` lên parser `json` (parser mà prettier chọn cho
 * mọi file .json), nên `testPath` là lớp guard bắt buộc: chỉ file có tên đúng
 * `project.json` mới được sort, mọi JSON khác đi qua nguyên vẹn. Logic sort
 * nằm trong ./sort.ts.
 */

// prettier/parser-babel là CJS và Node không nhận diện được named export
// `parsers` khi import bằng ESM, nên lấy module.exports qua require
const require = createRequire(import.meta.url);
const babelParsers = (
  require('prettier/parser-babel') as {
    parsers?: Record<string, Parser | undefined>;
  }
).parsers;

const jsonParser = babelParsers?.json;
if (!jsonParser) {
  throw new Error('prettier/parser-babel does not export the json parser');
}

/**
 * @returns True khi path là đúng file `project.json`, để không chạm vào các
 * JSON khác của workspace (nx.json, tsconfig...).
 */
export function testPath(path: string | undefined): boolean {
  return /(^|\\|\/)project\.json$/.test(path ?? '');
}

export const parsers: Plugin['parsers'] = {
  json: {
    ...jsonParser,
    preprocess(text, options) {
      const base = jsonParser.preprocess?.(text, options) ?? text;
      // Kiểu của prettier cho phép preprocess async; parser babel JSON chạy
      // sync trong thực tế, nên Promise được đưa thẳng qua không sort
      if (typeof base !== 'string') {
        return base;
      }

      if (!testPath(options.filepath)) {
        return base;
      }
      try {
        return sortProjectJson(base);
      } catch (error) {
        // SyntaxError là JSON.parse từ chối JSONC: trả nguyên văn để parser
        // gốc của prettier format; lỗi khác là regression trong sort và phải
        // lan truyền thay vì im lặng bỏ sort
        if (!(error instanceof SyntaxError)) {
          throw error;
        }
        return base;
      }
    },
  },
};

export const plugin: Plugin = { parsers };
export default plugin;
