import type { SyncRule } from '@commitlint/types';
import { getProjects } from '../library/get-projects';

export interface ScopeEnumOptions {
  // Scope hợp lệ ngoài danh sách project (vd release, deps).
  extras?: string[];
}

export const scopeEnum: SyncRule<ScopeEnumOptions> = (
  { scope },
  when = 'always',
  value,
) => {
  // Commit không scope thì không có gì để cưỡng, pass như builtin
  // scope-enum; check trước walk để không đọc filesystem.
  if (!scope) {
    return [true];
  }
  const scopes = [...getProjects(), ...(value?.extras ?? [])];
  // Workspace rỗng thì cũng không có gì để cưỡng, pass như builtin
  // scope-enum.
  if (scopes.length === 0) {
    return [true];
  }
  // Mirror scope-enum của commitlint 21: scope phân cách bởi dấu phẩy (có
  // thể kèm khoảng trắng) tách thành token, mọi token phải thuộc enum; nhờ
  // vậy một commit chạm nhiều project scope được danh sách đầy đủ.
  const isValid = scope.split(/, ?/).every((token) => scopes.includes(token));
  const message = `scope must ${
    when === 'never' ? 'not ' : ''
  }be one of [${scopes.join(', ')}]`;
  return when === 'never' ? [!isValid, message] : [isValid, message];
};
