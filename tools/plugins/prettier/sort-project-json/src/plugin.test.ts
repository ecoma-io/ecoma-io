import { describe, expect, it } from 'vitest';
import { type ParserOptions, format } from 'prettier';

import { parsers, testPath } from './plugin.ts';

const formatAsProjectJson = (
  source: string,
  extra: Record<string, unknown> = {},
): Promise<string> =>
  format(source, {
    plugins: [{ parsers }],
    ...extra,
  });

const keysOf = (source: string): Promise<string[]> =>
  formatAsProjectJson(source, { filepath: 'project.json' }).then((output) =>
    Object.keys(JSON.parse(output) as Record<string, unknown>),
  );

describe('testPath()', () => {
  it.each(['project.json', 'apps/home/project.json', 'a\\b\\project.json'])(
    'matches: %s',
    (path) => {
      expect(testPath(path)).toBe(true);
    },
  );
  it.each([
    'Project.json',
    'myproject.json',
    'project.jsonx',
    'nx.json',
    'foo.json',
    'bar.js',
    undefined,
  ])('does not match: %s', (path) => {
    expect(testPath(path)).toBe(false);
  });
});

describe('plugin', () => {
  const scrambled =
    '{"metadata":{"i":1},"tags":["x"],"name":"a","sourceRoot":"s","$schema":"x"}';

  it('sorts a scrambled project.json through the prettier pipeline', async () => {
    expect(await keysOf(scrambled)).toEqual([
      '$schema',
      'name',
      'sourceRoot',
      'tags',
      'metadata',
    ]);
  });

  it('passes JSONC through to the native parser instead of crashing', async () => {
    const source = '{\n  // c\n  "name": "a",\n}\n';
    const native = await format(source, { parser: 'json' });
    expect(
      await formatAsProjectJson(source, { filepath: 'project.json' }),
    ).toBe(native);
  });

  it('propagates non-parse errors from the sort path instead of swallowing them', () => {
    const deep = '{"a":'.repeat(100_000) + '1' + '}'.repeat(100_000);
    expect(() =>
      parsers?.json?.preprocess?.(deep, {
        filepath: 'project.json',
      } as ParserOptions),
    ).toThrow(RangeError);
  });

  it('does not sort files that are not project.json', async () => {
    const output = await formatAsProjectJson(scrambled, {
      parser: 'json',
      filepath: 'nx.json',
    });
    expect(Object.keys(JSON.parse(output) as Record<string, unknown>)).toEqual([
      'metadata',
      'tags',
      'name',
      'sourceRoot',
      '$schema',
    ]);
  });
});
