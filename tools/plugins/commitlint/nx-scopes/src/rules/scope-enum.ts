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
  // Chính sách một commit một project (owner: AGENTS.md Ship): scope chỉ
  // nhận đúng một token; scope phân cách dấu phẩy là vi phạm cấu trúc nên
  // báo lỗi riêng, không in danh sách enum dài.
  const isSingle = !scope.includes(',');
  const isValid = isSingle && scopes.includes(scope);
  const message = isSingle
    ? `scope must ${
        when === 'never' ? 'not ' : ''
      }be one of [${scopes.join(', ')}]`
    : 'scope must name exactly one project; a commit belongs to a single Nx project';
  return when === 'never' ? [!isValid, message] : [isValid, message];
};
