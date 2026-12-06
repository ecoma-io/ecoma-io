import { describe, expect, it } from 'vitest';
import { Linter } from 'eslint';
import * as jsoncParser from 'jsonc-eslint-parser';
import { plugin } from './plugin';

const linter = new Linter({ configType: 'flat' });

function lintProjectJson(code: string) {
  return linter.verify(code, {
    plugins: { 'project-configuration': plugin },
    languageOptions: { parser: jsoncParser },
    rules: {
      'project-configuration/no-project-root': 'error',
      'project-configuration/valid-metadata': 'error',
      'project-configuration/valid-schema-path': 'error',
    },
  });
}

describe('plugin', () => {
  // The parser already fails empty input with a fatal error, so the rules
  // intentionally add no violation of their own for empty project.json files.
  it.each(['', '   \n  '])(
    'adds no rule violations for empty input (%j)',
    (code) => {
      const messages = lintProjectJson(code);
      expect(messages).toHaveLength(1);
      expect(messages[0]?.fatal).toBe(true);
      expect(messages[0]?.ruleId).toBeNull();
    },
  );
});
