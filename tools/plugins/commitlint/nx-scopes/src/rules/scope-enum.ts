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
  const scopes = [...getProjects(), ...(value?.extras ?? [])];
  // Commit không scope hoặc workspace rỗng thì không có gì để cưỡng, pass
  // như builtin scope-enum.
  if (!scope || scopes.length === 0) {
    return [true];
  }
  const isValid = scopes.includes(scope);
  const message = `scope must ${
    when === 'never' ? 'not ' : ''
  }be one of [${scopes.join(', ')}]`;
  return when === 'never' ? [!isValid, message] : [isValid, message];
};
