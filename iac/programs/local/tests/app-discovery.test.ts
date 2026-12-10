import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { appHost, discoverWebApps, scanServerModules } from '../src/apps';

let roots: string[] = [];

const makeRoot = (): string => {
  const root = mkdtempSync(path.join(tmpdir(), 'iac-local-apps-'));
  roots.push(root);
  return root;
};

const makeWebApp = (root: string, name: string, configName: string): string => {
  const appDir = path.join(root, name);
  mkdirSync(appDir, { recursive: true });
  writeFileSync(path.join(appDir, configName), 'export default {};\n');
  return appDir;
};

afterEach(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
  roots = [];
});

describe('web app discovery', () => {
  it('discovers Nuxt app directories sorted by name across config extensions', () => {
    const root = makeRoot();
    makeWebApp(root, 'zeta-site', 'nuxt.config.ts');
    makeWebApp(root, 'alpha-site', 'nuxt.config.mjs');
    makeWebApp(root, 'not-an-app', 'README.md');
    mkdirSync(path.join(root, 'empty-dir'), { recursive: true });

    expect(discoverWebApps(root)).toEqual(['alpha-site', 'zeta-site']);
  });

  it('rejects a root without any Nuxt app', () => {
    const root = makeRoot();
    makeWebApp(root, 'plain-dir', 'package.json');

    expect(() => discoverWebApps(root)).toThrow(/no Nuxt web apps/u);
  });

  it('builds the local host name from the app name and deployment slug', () => {
    expect(appHost('home-site', 'abc123')).toBe('home-site-abc123.fbi.com');
  });
});

describe('server module scan', () => {
  const makeServer = (root: string): string => {
    const serverDir = path.join(root, 'server');
    mkdirSync(path.join(serverDir, 'chunks', 'sub'), { recursive: true });
    writeFileSync(path.join(serverDir, 'index.mjs'), 'export default 1;\n');
    writeFileSync(path.join(serverDir, 'index.mjs.map'), '{}\n');
    writeFileSync(
      path.join(serverDir, 'chunks', 'nitro.mjs'),
      'export const a = 1;\n',
    );
    writeFileSync(
      path.join(serverDir, 'chunks', 'sub', 'deep.mjs'),
      'export const b = 2;\n',
    );
    writeFileSync(path.join(serverDir, 'chunks', 'logo.svg'), '<svg/>');
    return serverDir;
  };

  it('lists every mjs module with the entry first and relative names', () => {
    const serverDir = makeServer(makeRoot());

    expect(scanServerModules(serverDir)).toEqual([
      'index.mjs',
      'chunks/nitro.mjs',
      'chunks/sub/deep.mjs',
    ]);
  });

  it('rejects a bundle without the index entry module', () => {
    const root = makeRoot();
    const serverDir = path.join(root, 'server');
    mkdirSync(serverDir, { recursive: true });
    writeFileSync(path.join(serverDir, 'chunks.mjs'), 'export {};\n');

    expect(() => scanServerModules(serverDir)).toThrow(/no index.mjs entry/u);
  });
});
