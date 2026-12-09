import { describe, expect, it, vi } from 'vitest';
import { createNodes } from './plugin';
import { existsSync } from 'node:fs';

vi.mock('node:fs', () => ({ existsSync: vi.fn(() => false) }));

const existsSyncMock = vi.mocked(existsSync);

type Entry = [
  string,
  {
    projects: Record<
      string,
      { root: string; targets: Record<string, Record<string, unknown>> }
    >;
  },
];
const createContext = () => ({ workspaceRoot: '/fake-root' }) as never;

function buildTarget(results: Entry[], index: number, root: string) {
  const project = results[index]?.[1].projects[root];
  const target = project?.targets.build;
  if (target === undefined) {
    throw new Error(`Missing build target for ${root} (result ${index})`);
  }
  return target;
}

describe('createNodes', () => {
  it('infers a cacheable build target from a nuxt.config.ts path', async () => {
    const results = (await createNodes[1](
      ['apps/nuxt-hello/nuxt.config.ts'],
      {},
      createContext(),
    )) as Entry[];

    const target = buildTarget(results, 0, 'apps/nuxt-hello');
    expect(target.command).toBe('nuxt build');
    expect(target.options).toEqual({
      cwd: 'apps/nuxt-hello',
      env: { NITRO_PRESET: 'cloudflare_module' },
    });
    expect(target.cache).toBe(true);
    expect(target.outputs).toEqual(['{projectRoot}/.output']);
    expect(target.metadata).toMatchObject({ technologies: ['nuxt'] });
  });

  it('exposes one nuxt --envName configuration per deployment environment', async () => {
    const results = (await createNodes[1](
      ['apps/webs/home-site/nuxt.config.ts'],
      {},
      createContext(),
    )) as Entry[];

    const target = buildTarget(results, 0, 'apps/webs/home-site');
    expect(target.configurations).toEqual({
      local: { command: 'nuxt build --envName local' },
      preview: { command: 'nuxt build --envName preview' },
      staging: { command: 'nuxt build --envName staging' },
      production: { command: 'nuxt build --envName production' },
    });
    expect(target.defaultConfiguration).toBe('production');
  });

  it('infers a build target from a nuxt.config.mjs path', async () => {
    const results = (await createNodes[1](
      ['apps/nuxt-mjs/nuxt.config.mjs'],
      {},
      createContext(),
    )) as Entry[];

    const target = buildTarget(results, 0, 'apps/nuxt-mjs');
    expect(target.command).toBe('nuxt build');
    expect(target.options).toEqual({
      cwd: 'apps/nuxt-mjs',
      env: { NITRO_PRESET: 'cloudflare_module' },
    });
  });

  it('skips a config at the workspace root when root has no project.json', async () => {
    existsSyncMock.mockReturnValue(false);
    const results = (await createNodes[1](
      ['nuxt.config.ts'],
      {},
      createContext(),
    )) as Entry[];

    expect(results[0]?.[1].projects).toEqual({});
  });

  it('keeps results aligned with input file order', async () => {
    existsSyncMock.mockReturnValue(false);
    const results = (await createNodes[1](
      ['apps/b/nuxt.config.ts', 'apps/a/nuxt.config.mjs'],
      {},
      createContext(),
    )) as Entry[];

    expect(Object.keys(results[0]?.[1].projects ?? {})).toEqual(['apps/b']);
    expect(Object.keys(results[1]?.[1].projects ?? {})).toEqual(['apps/a']);
  });
});
