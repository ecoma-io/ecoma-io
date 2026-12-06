import { describe, expect, it, vi } from 'vitest';
import { createNodes } from './plugin';
import { existsSync } from 'node:fs';

// `vi.mock` hoisted nên dùng `vi.fn()` thuần rồi set mockReturnValue per-test
// thay vì tham chiếu `existsSync` thật (biến top-level không truy cập được
// trong factory).
vi.mock('node:fs', () => ({ existsSync: vi.fn(() => false) }));

const existsSyncMock = vi.mocked(existsSync);

// Kết quả createNodes theo index: [file, result]; `projects` luôn có mặt
// (mọi nhánh đều trả { projects: {...} }).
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

// Truy cập fail-loud: thiếu entry thì throw thông điệp rõ ràng thay vì để
// TypeError phát sinh ở sâu trong chuỗi property (noUncheckedIndexedAccess).
function prepareTarget(results: Entry[], index: number, root: string) {
  const project = results[index]?.[1].projects[root];
  const target = project?.targets.prepare;
  if (target === undefined) {
    throw new Error(`Missing prepare target for ${root} (result ${index})`);
  }
  return target;
}

describe('createNodes', () => {
  it('infers a prepare target from a nuxt.config.ts path', async () => {
    const results = (await createNodes[1](
      ['apps/nuxt-hello/nuxt.config.ts'],
      {},
      createContext(),
    )) as Entry[];

    const target = prepareTarget(results, 0, 'apps/nuxt-hello');
    expect(target.command).toBe('nuxt prepare');
    expect(target.options).toEqual({ cwd: 'apps/nuxt-hello' });
    expect(target.cache).toBe(false);
    expect(target.metadata).toMatchObject({ technologies: ['nuxt'] });
  });

  it('infers a prepare target from a nuxt.config.mjs path', async () => {
    const results = (await createNodes[1](
      ['apps/nuxt-mjs/nuxt.config.mjs'],
      {},
      createContext(),
    )) as Entry[];

    const target = prepareTarget(results, 0, 'apps/nuxt-mjs');
    expect(target.command).toBe('nuxt prepare');
    expect(target.options).toEqual({ cwd: 'apps/nuxt-mjs' });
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
