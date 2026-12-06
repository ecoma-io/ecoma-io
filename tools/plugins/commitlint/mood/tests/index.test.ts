import lint from '@commitlint/lint';
import load from '@commitlint/load';
import { RuleConfigSeverity, type UserConfig } from '@commitlint/types';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';

import plugin from '../index';

const CONFIG: UserConfig = {
  rules: {
    'mood/subject-imperative': [RuleConfigSeverity.Error, 'always'],
  },
  plugins: [plugin],
};

// cwd ngoài repo để load() khi leo cây ancestor không nhặt
// commitlint.config.mjs của repo (có rule của plugin khác, không nằm trong
// CONFIG này).
const SETTINGS = { cwd: tmpdir() };

describe('when using default config', () => {
  it('lint errors for adds against default config', async () => {
    const result = await load(CONFIG, SETTINGS).then(async (opts) => {
      return await lint('test: adds stuff and or things', opts.rules, opts);
    });
    expect(result.valid).toBe(false);
  });

  it('lint succeeds for present-imperative against default config', async () => {
    const result = await load(CONFIG, SETTINGS).then(async (opts) => {
      return await lint('test: add stuff and or things', opts.rules, opts);
    });
    expect(result.valid).toBe(true);
  });

  it('lint succeeds for past-tense after first word', async () => {
    const result = await load(CONFIG, SETTINGS).then(async (opts) => {
      return await lint('test: add stuff and added things', opts.rules, opts);
    });
    expect(result.valid).toBe(true);
  });
});
