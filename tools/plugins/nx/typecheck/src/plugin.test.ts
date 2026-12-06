import { describe, expect, it, vi } from 'vitest';
import { createNodes } from './plugin';
import { existsSync, readdirSync, type PathLike } from 'node:fs';
import { join } from 'node:path';

const dirent = (name: string, isDirectory = false) => ({
  name,
  isDirectory: () => isDirectory,
});

// `vi.mock` bị hoisted nên dùng `vi.fn()` thuần rồi set mockReturnValue
// per-test thay vì tham chiếu hàm thật (biến top-level không truy cập được
// trong factory).
vi.mock('node:fs', () => ({
  existsSync: vi.fn(() => false),
  readdirSync: vi.fn(() => []),
}));

const existsSyncMock = vi.mocked(existsSync);
const readdirSyncMock = vi.mocked(readdirSync);

// Kết quả createNodes theo index: [file, result].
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
function entryAt(results: Entry[], index: number): Entry {
  const entry = results[index];
  if (entry === undefined) {
    throw new Error(`Missing result entry at index ${index}`);
  }
  return entry;
}

function projectAt(entry: Entry, root: string) {
  const project = entry[1].projects[root];
  if (project === undefined) {
    throw new Error(`Missing project ${root}`);
  }
  return project;
}

function typecheckAt(results: Entry[], index: number, root: string) {
  const target = projectAt(entryAt(results, index), root).targets.typecheck;
  if (target === undefined) {
    throw new Error(`Missing typecheck target for ${root}`);
  }
  return target;
}

describe('createNodes', () => {
  it('infers a cargo typecheck target with static inputs from a Cargo.toml path', async () => {
    const results = (await createNodes[1](
      ['crates/add/Cargo.toml'],
      {},
      createContext(),
    )) as Entry[];

    const target = typecheckAt(results, 0, 'crates/add');
    expect(target.command).toBe('cargo check');
    expect(target.options).toEqual({ cwd: 'crates/add' });
    expect(target.cache).toBe(true);
    expect(target.inputs).toEqual([
      'default',
      '{projectRoot}/Cargo.toml',
      '{workspaceRoot}/Cargo.lock',
    ]);
    expect(target.outputs).toEqual([]);
  });

  it('infers only a typecheck target for a nuxt.config.ts path', async () => {
    const results = (await createNodes[1](
      ['apps/nuxt-hello/nuxt.config.ts'],
      {},
      createContext(),
    )) as Entry[];

    const project = projectAt(entryAt(results, 0), 'apps/nuxt-hello');
    expect(Object.keys(project.targets)).toEqual(['typecheck']);
    const typecheck = typecheckAt(results, 0, 'apps/nuxt-hello');
    expect(typecheck.command).toBe('nuxt typecheck');
    expect(typecheck.dependsOn).toBeUndefined();
    expect(typecheck.cache).toBe(true);
  });

  it('infers a typecheck target for a nuxt.config.mjs path', async () => {
    const results = (await createNodes[1](
      ['apps/nuxt-hello/nuxt.config.mjs'],
      {},
      createContext(),
    )) as Entry[];

    const typecheck = typecheckAt(results, 0, 'apps/nuxt-hello');
    expect(typecheck.command).toBe('nuxt typecheck');
  });

  it('skips manifests at the workspace root when root has no project.json', async () => {
    existsSyncMock.mockReturnValue(false);
    const results = (await createNodes[1](
      ['Cargo.toml', 'nuxt.config.ts', 'tsconfig.json'],
      {},
      createContext(),
    )) as Entry[];

    expect(entryAt(results, 0)[1].projects).toEqual({});
    expect(entryAt(results, 1)[1].projects).toEqual({});
    expect(entryAt(results, 2)[1].projects).toEqual({});
  });

  it('keeps results aligned with input file order across branches', async () => {
    existsSyncMock.mockReturnValue(false);
    const results = (await createNodes[1](
      ['apps/nuxt-hello/nuxt.config.ts', 'crates/add/Cargo.toml'],
      {},
      createContext(),
    )) as Entry[];

    expect(Object.keys(entryAt(results, 0)[1].projects)).toEqual([
      'apps/nuxt-hello',
    ]);
    expect(Object.keys(entryAt(results, 1)[1].projects)).toEqual([
      'crates/add',
    ]);
  });

  it('infers a tsc typecheck target from tsconfig.lib.json', async () => {
    existsSyncMock.mockReturnValue(false);
    const results = (await createNodes[1](
      ['tools/plugins/nx/lint/tsconfig.lib.json'],
      {},
      createContext(),
    )) as Entry[];

    const target = typecheckAt(results, 0, 'tools/plugins/nx/lint');
    expect(target.executor).toBe('@workspace/nx-plugin-typecheck:tsc');
    expect(target.options).toEqual({
      cwd: 'tools/plugins/nx/lint',
      tsConfig: 'tsconfig.lib.json',
    });
    expect(target.cache).toBe(true);
    expect(target.outputs).toEqual([
      '{projectRoot}/dist',
      '{projectRoot}/out-tsc',
    ]);
  });

  it('prefers tsconfig.app.json over tsconfig.lib.json', async () => {
    existsSyncMock.mockImplementation((p: PathLike) =>
      String(p).endsWith('tsconfig.app.json'),
    );
    const results = (await createNodes[1](
      ['apps/a/tsconfig.app.json', 'apps/a/tsconfig.lib.json'],
      {},
      createContext(),
    )) as Entry[];

    const target = typecheckAt(results, 0, 'apps/a');
    expect(target.options).toEqual({
      cwd: 'apps/a',
      tsConfig: 'tsconfig.app.json',
    });
    expect(entryAt(results, 1)[1].projects).toEqual({});
  });

  it('falls back to tsconfig.json when no app or lib config exists', async () => {
    existsSyncMock.mockReturnValue(false);
    const results = (await createNodes[1](
      ['apps/a/tsconfig.json'],
      {},
      createContext(),
    )) as Entry[];

    const target = typecheckAt(results, 0, 'apps/a');
    expect(target.options).toEqual({
      cwd: 'apps/a',
      tsConfig: 'tsconfig.json',
    });
  });

  it('prefers the solution tsconfig.json over lib and app configs', async () => {
    existsSyncMock.mockImplementation(
      (p: PathLike) =>
        String(p).endsWith('tsconfig.json') ||
        String(p).endsWith('tsconfig.lib.json'),
    );
    const results = (await createNodes[1](
      ['apps/a/tsconfig.json', 'apps/a/tsconfig.lib.json'],
      {},
      createContext(),
    )) as Entry[];

    const target = typecheckAt(results, 0, 'apps/a');
    expect(target.options).toEqual({
      cwd: 'apps/a',
      tsConfig: 'tsconfig.json',
    });
    expect(entryAt(results, 1)[1].projects).toEqual({});
  });

  it('skips tsconfig projects that a nuxt config owns', async () => {
    existsSyncMock.mockImplementation((p: PathLike) =>
      String(p).endsWith('nuxt.config.ts'),
    );
    const results = (await createNodes[1](
      ['apps/nuxt-hello/tsconfig.json'],
      {},
      createContext(),
    )) as Entry[];

    expect(entryAt(results, 0)[1].projects).toEqual({});
  });

  it('infers a vue-tsc typecheck target for a project containing .vue files', async () => {
    existsSyncMock.mockReturnValue(false);
    readdirSyncMock.mockImplementation(((dir: PathLike) =>
      String(dir).endsWith('/apps/ui') ? [dirent('button.vue')] : []) as never);
    const results = (await createNodes[1](
      ['apps/ui/tsconfig.json'],
      {},
      createContext(),
    )) as Entry[];

    const target = typecheckAt(results, 0, 'apps/ui');
    expect(target.command).toBe('vue-tsc -b tsconfig.json');
    expect(target.options).toEqual({ cwd: 'apps/ui' });
    expect(target.executor).toBeUndefined();
    expect(target.inputs).toEqual([
      'default',
      '^default',
      { externalDependencies: ['typescript', 'vue-tsc'] },
    ]);
    expect(target.outputs).toEqual([
      '{projectRoot}/dist',
      '{projectRoot}/out-tsc',
    ]);
  });

  it('does not descend into ignored dirs when scanning for .vue files', async () => {
    existsSyncMock.mockReturnValue(false);
    readdirSyncMock.mockImplementation(((dir: PathLike) => {
      const path = String(dir);
      return path.endsWith('/apps/ui')
        ? [dirent('node_modules', true)]
        : path.endsWith('/apps/ui/node_modules')
          ? [dirent('deep.vue')]
          : [];
    }) as never);
    const results = (await createNodes[1](
      ['apps/ui/tsconfig.json'],
      {},
      createContext(),
    )) as Entry[];

    const target = typecheckAt(results, 0, 'apps/ui');
    expect(target.executor).toBe('@workspace/nx-plugin-typecheck:tsc');
    expect(target.command).toBeUndefined();
  });

  it('infers a tsc typecheck target for the root project even when child projects contain .vue files', async () => {
    existsSyncMock.mockImplementation(
      (p: PathLike) => String(p) === join('/fake-root', 'project.json'),
    );
    readdirSyncMock.mockImplementation(((dir: PathLike) => {
      const path = String(dir);
      return path === '/fake-root'
        ? [dirent('apps/ui', true)]
        : path === '/fake-root/apps/ui'
          ? [dirent('button.vue')]
          : [];
    }) as never);
    const results = (await createNodes[1](
      ['tsconfig.json'],
      {},
      createContext(),
    )) as Entry[];

    const target = typecheckAt(results, 0, '.');
    expect(target.executor).toBe('@workspace/nx-plugin-typecheck:tsc');
    expect(target.command).toBeUndefined();
  });

  it('emits nothing for a .vue file path itself', async () => {
    existsSyncMock.mockReturnValue(false);
    const results = (await createNodes[1](
      ['apps/ui/src/button.vue'],
      {},
      createContext(),
    )) as Entry[];

    expect(entryAt(results, 0)[1].projects).toEqual({});
  });
});
