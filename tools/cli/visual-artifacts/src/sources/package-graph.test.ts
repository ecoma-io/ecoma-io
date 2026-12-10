import { describe, expect, it } from 'vitest';

import { ArtifactError } from '../domain/errors';
import {
  groupForPath,
  mapPackageGraph,
  parsePackageDocument,
} from './package-graph';

describe('package document parsing', () => {
  it('accepts an array of package entries', () => {
    expect(
      parsePackageDocument([
        {
          name: 'a',
          path: 'apps/a',
          dependencies: { b: '1.0.0' },
          devDependencies: { c: '2.0.0' },
        },
      ]),
    ).toEqual([{ name: 'a', path: 'apps/a', dependencies: ['b', 'c'] }]);
  });

  it('accepts a pnpm importers document', () => {
    expect(
      parsePackageDocument({
        importers: [{ name: 'a', path: 'apps/a' }],
      }),
    ).toEqual([{ name: 'a', path: 'apps/a', dependencies: [] }]);
  });

  it('accepts a single package entry', () => {
    expect(parsePackageDocument({ name: 'a', path: 'apps/a' })).toEqual([
      { name: 'a', path: 'apps/a', dependencies: [] },
    ]);
  });

  it('rejects an entry without a name', () => {
    expect(() => parsePackageDocument([{ path: 'apps/a' }])).toThrow(
      ArtifactError,
    );
  });

  it('rejects a dependency block that is not an object', () => {
    expect(() =>
      parsePackageDocument([
        { name: 'a', path: 'apps/a', dependencies: ['b'] },
      ]),
    ).toThrow(/must be an object keyed by package name/u);
  });
});

describe('package grouping', () => {
  it('groups by the directory of the package path', () => {
    expect(groupForPath('/ws', 'apps/webs/home-site')).toBe('apps/webs');
  });

  it('groups a workspace-root package separately', () => {
    expect(groupForPath('/ws', 'package.json')).toBe('(root)');
  });

  it('marks packages outside the workspace as external', () => {
    expect(groupForPath('/ws', '/elsewhere/pkg')).toBe('(external)');
  });
});

describe('package graph mapping', () => {
  const PAYLOAD = mapPackageGraph('/ws', [
    { name: 'zeta-lib', path: 'libs/zeta-lib', dependencies: ['alpha-app'] },
    { name: 'alpha-app', path: 'apps/alpha-app', dependencies: ['zeta-lib'] },
    { name: 'infra-stack', path: 'iac/stacks/app', dependencies: [] },
    { name: 'outside', path: '/elsewhere/outside', dependencies: [] },
    { name: 'alpha-app', path: 'apps/alpha-app', dependencies: ['zeta-lib'] },
  ]);

  it('sorts nodes by id and assigns a kind from the root bucket', () => {
    expect(PAYLOAD.nodes.map((node) => node.id)).toEqual([
      'alpha-app',
      'infra-stack',
      'outside',
      'zeta-lib',
    ]);
    expect(PAYLOAD.nodes.map((node) => node.kind)).toEqual([
      'app',
      'infra',
      'lib',
      'lib',
    ]);
  });

  it('keeps one edge per pair of known packages', () => {
    expect(PAYLOAD.edges).toEqual([
      { from: 'alpha-app', to: 'zeta-lib', kind: 'static' },
      { from: 'zeta-lib', to: 'alpha-app', kind: 'static' },
    ]);
  });

  it('declares the layered layout used by the renderer', () => {
    expect(PAYLOAD.layout).toEqual({
      algorithm: 'elk-layered',
      options: { 'elk.direction': 'RIGHT' },
    });
  });
});
