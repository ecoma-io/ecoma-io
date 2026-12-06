import type { Linter } from 'eslint';
import noDeadLinks from './rules/no-dead-links';

export const plugin = {
  meta: {
    name: 'eslint-plugin-markdown-integrity',
    version: '0.0.0',
  },
  rules: {
    'no-dead-links': noDeadLinks,
  },
};

export const configs: { recommended: Linter.Config[] } = {
  recommended: [
    {
      name: 'markdown-integrity/recommended-setup',
      files: ['**/*.md'],
      plugins: { 'markdown-integrity': plugin },
    },
    {
      name: 'markdown-integrity/recommended-rules',
      files: ['**/*.md'],
      rules: {
        'markdown-integrity/no-dead-links': 'error',
      },
    },
  ],
};
