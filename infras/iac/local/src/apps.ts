import { existsSync, readdirSync } from 'node:fs';
import * as path from 'node:path';

const NUXT_CONFIG_NAMES = [
  'nuxt.config.ts',
  'nuxt.config.mts',
  'nuxt.config.js',
  'nuxt.config.mjs',
];

export const appHost = (appName: string, slug: string): string =>
  `${appName}-${slug}.fbi.com`;

export const discoverWebApps = (appsWebRoot: string): string[] => {
  const names = readdirSync(appsWebRoot, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        NUXT_CONFIG_NAMES.some((config) =>
          existsSync(path.join(appsWebRoot, entry.name, config)),
        ),
    )
    .map((entry) => entry.name)
    .sort();
  if (names.length === 0) {
    throw new Error(`no Nuxt web apps found under ${appsWebRoot}`);
  }
  return names;
};

export const scanServerModules = (serverDir: string): string[] => {
  const walk = (dir: string, prefix: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        return walk(path.join(dir, entry.name), rel);
      }
      return rel.endsWith('.mjs') ? [rel] : [];
    });
  const modules = walk(serverDir, '').sort();
  if (!modules.includes('index.mjs')) {
    throw new Error(`bundle has no index.mjs entry: ${serverDir}`);
  }
  return ['index.mjs', ...modules.filter((module) => module !== 'index.mjs')];
};
