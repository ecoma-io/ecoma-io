import type { Linter } from 'eslint';
import * as jsoncParser from 'jsonc-eslint-parser';
import noProjectRoot from './rules/no-project-root';
import validMetadata from './rules/valid-metadata';
import validSchemaPath from './rules/valid-schema-path';

export const plugin = {
  meta: {
    name: 'eslint-plugin-project-configuration',
    version: '0.0.0',
  },
  rules: {
    'no-project-root': noProjectRoot,
    'valid-metadata': validMetadata,
    'valid-schema-path': validSchemaPath,
  },
};

export const configs: { recommended: Linter.Config[] } = {
  recommended: [
    {
      name: 'project-configuration/recommended-setup',
      files: ['**/project.json'],
      languageOptions: { parser: jsoncParser },
      plugins: { 'project-configuration': plugin },
    },
    {
      name: 'project-configuration/recommended-rules',
      files: ['**/project.json'],
      rules: {
        'project-configuration/no-project-root': 'error',
        'project-configuration/valid-metadata': 'error',
        'project-configuration/valid-schema-path': 'error',
      },
    },
  ],
};
