import { describe, expect, it } from 'vitest';
import { LINT_TARGET_NAME, PROJECT_CONFIG_FILENAMES } from './shared';

describe('LINT_TARGET_NAME', () => {
  it('is the canonical lint target owned by the plugin', () => {
    expect(LINT_TARGET_NAME).toBe('lint');
  });
});

describe('PROJECT_CONFIG_FILENAMES', () => {
  it('declares project.json as the only project manifest', () => {
    expect(PROJECT_CONFIG_FILENAMES).toEqual(['project.json']);
  });
});
