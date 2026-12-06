import { describe, expect, it } from 'vitest';

import { sortProjectJson } from './sort.ts';

const parse = (source: string): Record<string, unknown> =>
  JSON.parse(source) as Record<string, unknown>;

const sort = (source: string): string => sortProjectJson(source);

const keysOf = (source: string, path: string[] = []): string[] => {
  let value: unknown = JSON.parse(sort(source));
  for (const key of path) {
    value = (value as Record<string, unknown>)[key];
  }
  return Object.keys(value as Record<string, unknown>);
};

describe('sortProjectJson', () => {
  it('orders top-level fields by the canonical order', () => {
    expect(
      keysOf(
        '{"metadata":{},"tags":["x"],"name":"a","sourceRoot":"s","$schema":"x"}',
      ),
    ).toEqual(['$schema', 'name', 'sourceRoot', 'tags', 'metadata']);
  });

  it('places metadata after implicitDependencies and before namedInputs', () => {
    expect(
      keysOf(
        '{"namedInputs":{"a":[]},"metadata":{},"implicitDependencies":["b"],"tags":[],"name":"a"}',
      ),
    ).toEqual([
      'name',
      'tags',
      'implicitDependencies',
      'metadata',
      'namedInputs',
    ]);
  });

  it('appends unknown fields alphabetically after known ones', () => {
    expect(keysOf('{"name":"a","zzz":1,"aa":2}')).toEqual([
      'name',
      'aa',
      'zzz',
    ]);
  });

  it('sorts tags and implicitDependencies arrays', () => {
    expect(parse(sort('{"tags":["b","a"]}')).tags).toEqual(['a', 'b']);
    expect(
      parse(sort('{"implicitDependencies":["b","a"]}')).implicitDependencies,
    ).toEqual(['a', 'b']);
  });

  it('leaves non-string arrays untouched', () => {
    expect(parse(sort('{"tags":[1,2]}')).tags).toEqual([1, 2]);
  });

  it('sorts namedInputs keys but keeps their array values untouched', () => {
    const sorted = parse(sort('{"namedInputs":{"zz":["b","a"],"aa":[]}}'));
    expect(Object.keys(sorted.namedInputs as Record<string, unknown>)).toEqual([
      'aa',
      'zz',
    ]);
    expect((sorted.namedInputs as Record<string, unknown>).zz).toEqual([
      'b',
      'a',
    ]);
  });

  it('sorts targets by name and target config keys', () => {
    expect(
      keysOf('{"targets":{"build-b":{},"build-a":{}}}', ['targets']),
    ).toEqual(['build-a', 'build-b']);
    expect(
      keysOf(
        '{"targets":{"t":{"cache":true,"executor":"x","options":{"zz":1,"aa":2}}}}',
        ['targets', 't'],
      ),
    ).toEqual(['executor', 'options', 'cache']);
    expect(
      keysOf('{"targets":{"t":{"executor":"x","options":{"zz":1,"aa":2}}}}', [
        'targets',
        't',
        'options',
      ]),
    ).toEqual(['aa', 'zz']);
  });

  it('puts command-form targets with command first', () => {
    expect(
      keysOf('{"targets":{"t":{"metadata":"m","command":"x","options":{}}}}', [
        'targets',
        't',
      ]),
    ).toEqual(['command', 'options', 'metadata']);
  });

  it('orders executor before command within the same target', () => {
    expect(
      keysOf('{"targets":{"t":{"command":"x","executor":"y"}}}', [
        'targets',
        't',
      ]),
    ).toEqual(['executor', 'command']);
  });

  it('sorts configurations by name and their contents deeply', () => {
    expect(
      keysOf(
        '{"targets":{"t":{"executor":"x","configurations":{"prod-b":{"zz":1,"aa":2},"prod-a":{}}}}}',
        ['targets', 't', 'configurations'],
      ),
    ).toEqual(['prod-a', 'prod-b']);
    expect(
      keysOf(
        '{"targets":{"t":{"executor":"x","configurations":{"prod-b":{"zz":1,"aa":2}}}}}',
        ['targets', 't', 'configurations', 'prod-b'],
      ),
    ).toEqual(['aa', 'zz']);
    expect(
      keysOf(
        '{"targets":{"t":{"executor":"x","options":{"outer":{"zz":{"bb":1,"aa":2}}}}}}',
        ['targets', 't', 'options', 'outer', 'zz'],
      ),
    ).toEqual(['aa', 'bb']);
  });

  it('keeps a literal __proto__ key as a normal field', () => {
    const sorted = parse(sort('{"__proto__":{"x":1},"name":"n"}'));
    expect(Object.keys(sorted)).toEqual(['name', '__proto__']);
    expect(sorted.__proto__).toEqual({ x: 1 });
  });

  it('accepts an object and returns a sorted object', () => {
    expect(Object.keys(sortProjectJson({ metadata: {}, name: 'a' }))).toEqual([
      'name',
      'metadata',
    ]);
  });

  it('preserves indentation and trailing newline', () => {
    const source = '{\n    "metadata": {},\n    "name": "a"\n}\n';
    expect(sort(source)).toBe('{\n    "name": "a",\n    "metadata": {}\n}\n');
    expect(sort('{"name":"a"}')).toBe('{"name":"a"}');
  });

  it('preserves CRLF line endings', () => {
    expect(sort('{\r\n  "name": "a"\r\n}\r\n')).toBe(
      '{\r\n  "name": "a"\r\n}\r\n',
    );
  });
});
