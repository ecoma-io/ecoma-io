import type { Linter } from 'eslint';
import * as jsoncParser from 'jsonc-eslint-parser';
import targetsExist from './rules/targets-exist';

export const plugin = {
  meta: {
    name: 'eslint-plugin-tsconfig',
    version: '0.0.0',
  },
  rules: {
    'targets-exist': targetsExist,
  },
};

export const configs: { tsconfig: Linter.Config[] } = {
  tsconfig: [
    {
      name: 'tsconfig/tsconfig-setup',
      files: ['**/tsconfig*.json'],
      languageOptions: { parser: jsoncParser },
      plugins: { tsconfig: plugin },
    },
    {
      name: 'tsconfig/tsconfig-rules',
      files: ['**/tsconfig*.json'],
      rules: {
        'tsconfig/targets-exist': 'error',
      },
    },
  ],
};
