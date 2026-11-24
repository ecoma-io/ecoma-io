import { parse } from '@commitlint/parse';
import { describe, expect, it } from 'vitest';
import { scopeEnum } from './scope-enum';

const parsed = (scope?: string) =>
  parse(scope === undefined ? 'feat: subject' : `feat(${scope}): subject`);

describe('scopeEnum', () => {
  it('passes when the commit has no scope', async () => {
    expect(scopeEnum(await parsed(), 'always', { extras: [] })).toEqual([true]);
  });

  it('fails with the allowed list when the scope is unknown', async () => {
    const [valid, message] = scopeEnum(await parsed('bogus'), 'always', {
      extras: ['release'],
    }) as [boolean, string];
    expect(valid).toBe(false);
    expect(message).toContain('scope must be one of [');
    expect(message).toContain('release');
  });

  it('accepts an extra scope declared in options', async () => {
    const [valid] = scopeEnum(await parsed('release'), 'always', {
      extras: ['release'],
    });
    expect(valid).toBe(true);
  });

  it('inverts the result for the never condition', async () => {
    const [valid, message] = scopeEnum(await parsed('release'), 'never', {
      extras: ['release'],
    }) as [boolean, string];
    expect(valid).toBe(false);
    expect(message).toContain('scope must not be one of [');
  });
});
