import type { Linter } from 'eslint';
import englishOnly from './rules/english-only';

export const plugin = {
  meta: {
    name: 'eslint-plugin-agent-instructions',
    version: '0.0.0',
  },
  rules: {
    'english-only': englishOnly,
  },
};

export const configs: { recommended: Linter.Config[] } = {
  recommended: [
    {
      name: 'agent-instructions/recommended-setup',
      files: [
        '**/AGENTS.md',
        '.agents/skills/**/*.md',
        '.agents/agents/**/*.md',
      ],
      ignores: ['**/.claude/**', '**/.opencode/**'],
      plugins: { 'agent-instructions': plugin },
    },
    {
      name: 'agent-instructions/recommended-rules',
      files: [
        '**/AGENTS.md',
        '.agents/skills/**/*.md',
        '.agents/agents/**/*.md',
      ],
      ignores: ['**/.claude/**', '**/.opencode/**'],
      rules: {
        'agent-instructions/english-only': 'error',
      },
    },
  ],
};
