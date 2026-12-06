import { describe, expect, it } from 'vitest';
import { type ParserOptions, format } from 'prettier';

import { options, parsers, testPath } from './plugin.ts';

const formatAsPackageJson = (
  source: string,
  extra: Record<string, unknown> = {},
): Promise<string> =>
  format(source, {
    plugins: [{ parsers, options }],
    ...extra,
  });

const keysOf = (source: string): Promise<string[]> =>
  formatAsPackageJson(source, { filepath: 'package.json' }).then((output) =>
    Object.keys(JSON.parse(output) as Record<string, unknown>),
  );

describe('testPath()', () => {
  it.each(['package.json', 'foo/bar/package.json', 'foo\\bar\\package.json'])(
    'matches: %s',
    (path) => {
      expect(testPath(path)).toBe(true);
    },
  );
  it.each([
    'Package.json',
    'package.JSON',
    'package-lock.json',
    'composer.json',
    'package.json/composer.json',
    'foo.json',
    'bar.js',
    undefined,
  ])('does not match: %s', (path) => {
    expect(testPath(path)).toBe(false);
  });
});

describe('plugin', () => {
  const scrambled =
    '{"devDependencies":{"b":"1","a":"2"},"scripts":{"test":"t"},"version":"1.0.0","name":"x"}';

  it('sorts a scrambled package.json through the prettier pipeline', async () => {
    expect(await keysOf(scrambled)).toEqual([
      'name',
      'version',
      'scripts',
      'devDependencies',
    ]);
    const output = await formatAsPackageJson(scrambled, {
      filepath: 'package.json',
    });
    const parsed = JSON.parse(output) as Record<string, unknown>;
    expect(
      Object.keys(parsed.devDependencies as Record<string, unknown>),
    ).toEqual(['a', 'b']);
  });

  it('passes JSONC with comments through unchanged for the native parser', () => {
    const source = '{\n  // c\n  "name": "a",\n}\n';
    const preprocess = parsers?.['json-stringify']?.preprocess;
    expect(
      preprocess?.(source, { filepath: 'package.json' } as ParserOptions),
    ).toBe(source);
  });

  it('formats trailing-comma JSONC exactly like prettier without the plugin', async () => {
    const source = '{\n  "version": "1.0.0",\n  "name": "a",\n}\n';
    const native = await format(source, { parser: 'json-stringify' });
    expect(
      await formatAsPackageJson(source, { filepath: 'package.json' }),
    ).toBe(native);
  });

  it('propagates non-parse errors from the sort path instead of swallowing them', () => {
    const deep = '{"a":'.repeat(100_000) + '1' + '}'.repeat(100_000);
    expect(() =>
      parsers?.['json-stringify']?.preprocess?.(deep, {
        filepath: 'package.json',
      } as ParserOptions),
    ).toThrow(RangeError);
  });

  it('does not sort files that are not package.json', async () => {
    const output = await formatAsPackageJson(scrambled, {
      parser: 'json-stringify',
      filepath: 'foo.json',
    });
    expect(Object.keys(JSON.parse(output) as Record<string, unknown>)).toEqual([
      'devDependencies',
      'scripts',
      'version',
      'name',
    ]);
  });

  it('follows the packageSortOrder option', async () => {
    const output = await formatAsPackageJson(scrambled, {
      filepath: 'package.json',
      packageSortOrder: ['version', 'name'],
    });
    expect(Object.keys(JSON.parse(output) as Record<string, unknown>)).toEqual([
      'version',
      'name',
      'scripts',
      'devDependencies',
    ]);
  });
});
