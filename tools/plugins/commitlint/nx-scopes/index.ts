// Commitlint plugin thay thế @commitlint/config-nx-scopes: scope-enum chấp
// nhận tên project Nx, đọc bằng walk project.json thay vì graph engine Nx.

import type { Plugin } from '@commitlint/types';
import { scopeEnum } from './src/rules/scope-enum';

const nxScopes: Plugin = {
  rules: {
    'nx-scopes/scope-enum': scopeEnum,
  },
};

export default nxScopes;
export { scopeEnum };
