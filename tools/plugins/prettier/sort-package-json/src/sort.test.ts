import { describe, expect, it } from 'vitest';

import { sortPackageJson } from './sort.ts';

const parse = (source: string): Record<string, unknown> =>
  JSON.parse(source) as Record<string, unknown>;

const sort = (source: string, options?: { sortOrder?: string[] }): string =>
  sortPackageJson(source, options);

const keysOf = (source: string, path: string[] = []): string[] => {
  let value: unknown = JSON.parse(sort(source));
  for (const key of path) {
    value = (value as Record<string, unknown>)[key];
  }
  return Object.keys(value as Record<string, unknown>);
};

describe('sortPackageJson', () => {
  it('orders top-level fields by the canonical order', () => {
    expect(
      keysOf(
        '{"devDependencies":{"b":"1"},"scripts":{"test":"t"},"version":"1.0.0","name":"x"}',
      ),
    ).toEqual(['name', 'version', 'scripts', 'devDependencies']);
  });

  it('places engines, packageManager and pnpm before the dependency groups', () => {
    expect(
      keysOf(
        '{"dependencies":{"a":"1"},"devDependencies":{"b":"1"},"optionalDependencies":{"c":"1"},"engines":{"node":">=22"},"packageManager":"pnpm@12.23.0","pnpm":{"overrides":{}}}',
      ),
    ).toEqual([
      'engines',
      'packageManager',
      'pnpm',
      'dependencies',
      'devDependencies',
      'optionalDependencies',
    ]);
  });

  it('appends unknown fields alphabetically after known ones', () => {
    expect(keysOf('{"name":"x","zzz":1,"aaa":2}')).toEqual([
      'name',
      'aaa',
      'zzz',
    ]);
  });

  it('keeps underscore-prefixed keys last', () => {
    expect(keysOf('{"name":"x","_local":1,"aaa":2}')).toEqual([
      'name',
      'aaa',
      '_local',
    ]);
  });

  it('sorts dependencies alphabetically', () => {
    expect(
      keysOf('{"dependencies":{"bb":"1","aa":"2"}}', ['dependencies']),
    ).toEqual(['aa', 'bb']);
  });

  it('sorts dependencies with locale comparison for npm', () => {
    expect(
      keysOf(
        '{"packageManager":"npm@10.0.0","dependencies":{"Zebra":"1","apple":"2"}}',
        ['dependencies'],
      ),
    ).toEqual(['apple', 'Zebra']);
  });

  it('sorts dependencies with plain comparison for pnpm', () => {
    expect(
      keysOf(
        '{"packageManager":"pnpm@9.0.0","dependencies":{"Zebra":"1","apple":"2"}}',
        ['dependencies'],
      ),
    ).toEqual(['Zebra', 'apple']);
  });

  it('detects npm from devEngines', () => {
    expect(
      keysOf(
        '{"devEngines":{"packageManager":{"name":"npm"}},"dependencies":{"Zebra":"1","apple":"2"}}',
        ['dependencies'],
      ),
    ).toEqual(['apple', 'Zebra']);
  });

  it('detects yarn or pnpm from their field', () => {
    expect(
      keysOf('{"pnpm":{},"dependencies":{"Zebra":"1","apple":"2"}}', [
        'dependencies',
      ]),
    ).toEqual(['Zebra', 'apple']);
  });

  it('detects npm from engines without reading lockfiles', () => {
    expect(
      keysOf(
        '{"engines":{"npm":">1"},"dependencies":{"Zebra":"1","apple":"2"}}',
        ['dependencies'],
      ),
    ).toEqual(['apple', 'Zebra']);
  });

  it('keeps scripts with a single dependency unsorted', () => {
    expect(keysOf('{"dependencies":{"only":"1"}}', ['dependencies'])).toEqual([
      'only',
    ]);
  });

  it('keeps pre and post scripts next to their script', () => {
    expect(
      keysOf(
        '{"scripts":{"posttest":"t","test":"t","pretest":"t","build":"b","prebuild":"b"}}',
        ['scripts'],
      ),
    ).toEqual(['prebuild', 'build', 'pretest', 'test', 'posttest']);
  });

  it('groups nested script names by prefix', () => {
    expect(
      keysOf(
        '{"scripts":{"build:z":"x","build:a":"x","lint":"x","build":"x"}}',
        ['scripts'],
      ),
    ).toEqual(['build', 'build:a', 'build:z', 'lint']);
  });

  it('keeps run-s wildcard scripts in their original order', () => {
    expect(
      keysOf(
        '{"devDependencies":{"npm-run-all2":"1"},"scripts":{"lint:z":"x","lint:a":"x","lint:b":"x","run":"run-s lint:*"}}',
        ['scripts'],
      ),
    ).toEqual(['lint:z', 'lint:a', 'lint:b', 'run']);
  });

  it('sorts exports with paths first and default condition last', () => {
    expect(
      keysOf(
        '{"exports":{"default":"./d.js","import":"./i.js","./lite":"./l.js","require":"./r.js"}}',
        ['exports'],
      ),
    ).toEqual(['./lite', 'import', 'require', 'default']);
  });

  it('sorts pnpm overrides by name then minimum semver version', () => {
    expect(
      keysOf(
        '{"pnpm":{"overrides":{"zod@^3.0.0":"x","aaa@^2.0.0":"y","zzz@^1.0.0":"w"}}}',
        ['pnpm', 'overrides'],
      ),
    ).toEqual(['aaa@^2.0.0', 'zod@^3.0.0', 'zzz@^1.0.0']);
    expect(
      keysOf('{"pnpm":{"overrides":{"a@^2.0.0":"1","a@^1.0.0":"2"}}}', [
        'pnpm',
        'overrides',
      ]),
    ).toEqual(['a@^1.0.0', 'a@^2.0.0']);
    expect(
      keysOf('{"pnpm":{"overrides":{"a@1.2.10":"2","a@1.2.3":"1"}}}', [
        'pnpm',
        'overrides',
      ]),
    ).toEqual(['a@1.2.3', 'a@1.2.10']);
  });

  it('orders override ranges without a parseable version deterministically', () => {
    const scrambled =
      '{"pnpm":{"overrides":{"a@2.5.0":"3","a@>10.0.0":"2","a@>9.0.0":"1"}}}';
    const expected = ['a@>10.0.0', 'a@>9.0.0', 'a@2.5.0'];
    for (const source of [
      '{"pnpm":{"overrides":{"a@>9.0.0":"1","a@>10.0.0":"2","a@2.5.0":"3"}}}',
      scrambled,
      '{"pnpm":{"overrides":{"a@>10.0.0":"2","a@2.5.0":"3","a@>9.0.0":"1"}}}',
    ]) {
      expect(keysOf(source, ['pnpm', 'overrides'])).toEqual(expected);
    }
    const once = sort(scrambled);
    expect(sort(once)).toBe(once);
  });

  it('sorts pnpm overrides handling scope, alternatives and unparseable ranges', () => {
    expect(
      keysOf(
        '{"pnpm":{"overrides":{"@scope/b@^1.0.0":"1","@scope/a@^2.0.0":"2"}}}',
        ['pnpm', 'overrides'],
      ),
    ).toEqual(['@scope/a@^2.0.0', '@scope/b@^1.0.0']);
    expect(
      keysOf('{"pnpm":{"overrides":{"a@>2.0.0||^1.0.0":"1","a@2.5.0":"2"}}}', [
        'pnpm',
        'overrides',
      ]),
    ).toEqual(['a@>2.0.0||^1.0.0', 'a@2.5.0']);
    expect(
      keysOf('{"pnpm":{"overrides":{"bb":"1","aa":"2"}}}', [
        'pnpm',
        'overrides',
      ]),
    ).toEqual(['aa', 'bb']);
  });

  it('sorts eslintConfig including rules, env and overrides', () => {
    expect(
      keysOf(
        '{"eslintConfig":{"rules":{"import-x/order":{},"aa":{},"bb/cc":{}},"env":{"node":true,"es2022":true},"overrides":[{"rules":{"zz":{},"aa":{}}}]}}',
        ['eslintConfig'],
      ),
    ).toEqual(['env', 'rules', 'overrides']);
    expect(
      keysOf(
        '{"eslintConfig":{"rules":{"import-x/order":{},"aa":{},"bb/cc":{}}}}',
        ['eslintConfig', 'rules'],
      ),
    ).toEqual(['aa', 'bb/cc', 'import-x/order']);
    expect(
      keysOf('{"eslintConfig":{"overrides":[{"rules":{"zz":{},"aa":{}}}]}}', [
        'eslintConfig',
        'overrides',
        '0',
        'rules',
      ]),
    ).toEqual(['aa', 'zz']);
    expect(
      keysOf('{"eslintConfig":{"env":{"node":true,"es2022":true}}}', [
        'eslintConfig',
        'env',
      ]),
    ).toEqual(['es2022', 'node']);
  });

  it('sorts prettier config and pushes overrides to the bottom', () => {
    expect(
      keysOf(
        '{"prettier":{"semi":true,"printWidth":80,"overrides":[{"options":{"semi":false},"files":"*.ts"}]}}',
        ['prettier'],
      ),
    ).toEqual(['printWidth', 'semi', 'overrides']);
    expect(
      keysOf(
        '{"prettier":{"overrides":[{"options":{"semi":false},"files":"*.ts"}]}}',
        ['prettier', 'overrides', '0'],
      ),
    ).toEqual(['files', 'options']);
  });

  it('sorts wireit scripts, dependencies and env', () => {
    expect(
      keysOf(
        '{"wireit":{"build":{"output":["x"],"command":"c","env":{"V":{"external":true,"default":"d"}},"dependencies":[{"script":"b","cascade":true},{"cascade":false,"script":"a"}]}}}',
        ['wireit', 'build'],
      ),
    ).toEqual(['command', 'dependencies', 'output', 'env']);
    expect(
      keysOf(
        '{"wireit":{"build":{"dependencies":[{"script":"b","cascade":true},{"cascade":false,"script":"a"}]}}}',
        ['wireit', 'build', 'dependencies', '1'],
      ),
    ).toEqual(['script', 'cascade']);
    expect(
      keysOf(
        '{"wireit":{"build":{"env":{"V":{"external":true,"default":"d"}}}}}',
        ['wireit', 'build', 'env', 'V'],
      ),
    ).toEqual(['external', 'default']);
  });

  it('uniques but does not sort keywords and files arrays', () => {
    expect(parse(sort('{"keywords":["b","a","b"]}')).keywords).toEqual([
      'b',
      'a',
    ]);
    expect(parse(sort('{"files":["b","a","b"]}')).files).toEqual(['b', 'a']);
    expect(
      parse(sort('{"bundledDependencies":["b","a","b"]}')).bundledDependencies,
    ).toEqual(['a', 'b']);
    expect(
      parse(sort('{"bundleDependencies":["b","a","b"]}')).bundleDependencies,
    ).toEqual(['a', 'b']);
  });

  it('leaves non-string arrays untouched', () => {
    expect(parse(sort('{"keywords":[1,2]}')).keywords).toEqual([1, 2]);
    expect(
      parse(sort('{"bundledDependencies":"a b"}')).bundledDependencies,
    ).toBe('a b');
  });

  it('sorts url-shaped fields by their canonical keys', () => {
    expect(
      keysOf('{"repository":{"url":"x","type":"git"}}', ['repository']),
    ).toEqual(['type', 'url']);
    expect(keysOf('{"bugs":{"email":"a","url":"b"}}', ['bugs'])).toEqual([
      'url',
      'email',
    ]);
    expect(keysOf('{"funding":{"url":"x","type":"y"}}', ['funding'])).toEqual([
      'type',
      'url',
    ]);
  });

  it('sorts people fields by name, email and url', () => {
    expect(
      keysOf('{"author":{"url":"u","name":"n","email":"e"}}', ['author']),
    ).toEqual(['name', 'email', 'url']);
    expect(
      keysOf('{"contributors":[{"url":"u","name":"n","email":"e"}]}', [
        'contributors',
        '0',
      ]),
    ).toEqual(['name', 'email', 'url']);
  });

  it('sorts bin, directories, volta and publishConfig', () => {
    expect(keysOf('{"bin":{"cli-b":"x","cli-a":"y"}}', ['bin'])).toEqual([
      'cli-a',
      'cli-b',
    ]);
    expect(
      keysOf('{"directories":{"test":"t","lib":"l","bin":"b"}}', [
        'directories',
      ]),
    ).toEqual(['lib', 'bin', 'test']);
    expect(
      keysOf('{"volta":{"yarn":"y","node":"n","npm":"p"}}', ['volta']),
    ).toEqual(['node', 'npm', 'yarn']);
    expect(
      keysOf('{"publishConfig":{"zz":1,"aa":2}}', ['publishConfig']),
    ).toEqual(['aa', 'zz']);
  });

  it('sorts workspaces arrays uniquely and objects deeply', () => {
    expect(parse(sort('{"workspaces":["b","a","a"]}')).workspaces).toEqual([
      'b',
      'a',
      'a',
    ]);
    expect(
      keysOf(
        '{"workspaces":{"packages":["b","a","a"],"catalog":{"z":"1","a":"2"}}}',
        ['workspaces'],
      ),
    ).toEqual(['packages', 'catalog']);
    expect(
      keysOf('{"workspaces":{"catalog":{"z":"1","a":"2"}}}', [
        'workspaces',
        'catalog',
      ]),
    ).toEqual(['a', 'z']);
  });

  it('sorts git hook configs in canonical hook order', () => {
    expect(
      keysOf('{"husky":{"hooks":{"pre-commit":"x","commit-msg":"y"}}}', [
        'husky',
        'hooks',
      ]),
    ).toEqual(['commit-msg', 'pre-commit']);
    expect(
      keysOf('{"simple-git-hooks":{"pre-commit":"x","commit-msg":"y"}}', [
        'simple-git-hooks',
      ]),
    ).toEqual(['commit-msg', 'pre-commit']);
  });

  it('sorts deep dependency metadata and oclif configs', () => {
    expect(
      keysOf('{"dependenciesMeta":{"z":{},"a":{}}}', ['dependenciesMeta']),
    ).toEqual(['a', 'z']);
    expect(
      keysOf('{"peerDependenciesMeta":{"z":{},"a":{}}}', [
        'peerDependenciesMeta',
      ]),
    ).toEqual(['a', 'z']);
    expect(
      keysOf('{"oclif":{"zz":{"bb":1,"aa":2},"aa":1}}', ['oclif', 'zz']),
    ).toEqual(['aa', 'bb']);
    expect(
      keysOf('{"resolutions":{"z":"1","a":"2"}}', ['resolutions']),
    ).toEqual(['a', 'z']);
  });

  it('sorts vscode badge and gallery banner shapes', () => {
    expect(
      keysOf('{"badges":[{"href":"h","description":"d","url":"u"}]}', [
        'badges',
        '0',
      ]),
    ).toEqual(['description', 'url', 'href']);
    expect(
      keysOf('{"galleryBanner":{"color":"x","category":"y"}}', [
        'galleryBanner',
      ]),
    ).toEqual(['category', 'color']);
  });

  it('orders devEngines.packageManager keys canonically', () => {
    expect(
      keysOf(
        '{"devEngines":{"packageManager":{"onFail":"x","version":"22","name":"node"}}}',
        ['devEngines', 'packageManager'],
      ),
    ).toEqual(['name', 'version', 'onFail']);
  });

  it('supports a custom sortOrder', () => {
    expect(keysOf('{"name":"x","version":"1.0.0","zzz":1}', [])).not.toEqual([
      'version',
      'name',
      'zzz',
    ]);
    expect(keysOf('{"name":"x","version":"1.0.0","zzz":1}', [])).toEqual([
      'name',
      'version',
      'zzz',
    ]);
    expect(
      Object.keys(
        parse(
          sort('{"name":"x","version":"1.0.0","zzz":1}', {
            sortOrder: ['version', 'name'],
          }),
        ),
      ),
    ).toEqual(['version', 'name', 'zzz']);
  });

  it('keeps a literal __proto__ key as a normal field', () => {
    const sorted = parse(sort('{"__proto__":{"x":1},"name":"n"}'));
    expect(Object.keys(sorted)).toEqual(['name', '__proto__']);
    expect(sorted.__proto__).toEqual({ x: 1 });
  });

  it('accepts an object and returns a sorted object', () => {
    expect(Object.keys(sortPackageJson({ zzz: 1, name: 'x' }))).toEqual([
      'name',
      'zzz',
    ]);
  });

  it('preserves indentation and trailing newline', () => {
    const source = '{\n    "zzz": 1,\n    "name": "x"\n}\n';
    const sorted = sort(source);
    expect(sorted).toBe('{\n    "name": "x",\n    "zzz": 1\n}\n');
    expect(sort('{"name":"x"}')).toBe('{"name":"x"}');
  });

  it('preserves CRLF line endings', () => {
    expect(sort('{\r\n  "name": "x"\r\n}\r\n')).toBe(
      '{\r\n  "name": "x"\r\n}\r\n',
    );
  });
});
