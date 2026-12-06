import type { Linter } from 'eslint';
import englishTestTitles from './rules/english-test-titles';
import chronologicalTestTitles from './rules/chronological-test-titles';
import englishHeadings from './rules/english-headings';

export const plugin = {
  meta: {
    name: 'eslint-plugin-language-policy',
    version: '0.0.0',
  },
  rules: {
    'english-test-titles': englishTestTitles,
    'chronological-test-titles': chronologicalTestTitles,
    'english-headings': englishHeadings,
  },
};

export const configs: { recommended: Linter.Config[] } = {
  recommended: [
    {
      name: 'language-policy/recommended-setup',
      files: ['**/*.{test,spec}.?(c|m)[jt]s?(x)'],
      plugins: { 'language-policy': plugin },
    },
    {
      name: 'language-policy/recommended-rules',
      files: ['**/*.{test,spec}.?(c|m)[jt]s?(x)'],
      rules: {
        'language-policy/english-test-titles': 'error',
        'language-policy/chronological-test-titles': 'error',
      },
    },
    {
      name: 'language-policy/recommended-markdown-setup',
      files: ['**/*.md'],
      plugins: { 'language-policy': plugin },
    },
    {
      name: 'language-policy/recommended-markdown-rules',
      files: ['**/*.md'],
      rules: {
        'language-policy/english-headings': 'error',
      },
    },
  ],
};
