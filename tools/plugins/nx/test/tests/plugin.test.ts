import type { CreateNodesContext } from '@nx/devkit';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createTempFixture } from '@workspace/test-utils';
import { createNodes } from '../src/plugin';

const realWorkspaceRoot = join(import.meta.dirname, '../../../../..');

function createContext(workspaceRoot = realWorkspaceRoot): CreateNodesContext {
  return {
    workspaceRoot,
    nxJsonConfiguration: JSON.parse(
      readFileSync(join(realWorkspaceRoot, 'nx.json'), 'utf-8'),
    ) as CreateNodesContext['nxJsonConfiguration'],
  };
}

const fixtures: { cleanup(): void }[] = [];

function createFixtureWorkspace(): string {
  const cacheDir = join(import.meta.dirname, '..', '.cache');
  mkdirSync(cacheDir, { recursive: true });
  const fixture = createTempFixture({
    baseDir: cacheDir,
    files: { 'package.json': JSON.stringify({ name: 'fixture' }) },
    prefix: 'nx-plugin-test-',
  });
  fixtures.push(fixture);
  return fixture.dir;
}

type Entry = [
  string,
  {
    projects: Record<
      string,
      { root: string; targets: Record<string, unknown> }
    >;
  },
];

// Truy cập fail-loud: thiếu entry thì throw thông điệp rõ ràng thay vì để
// TypeError phát sinh ở sâu trong chuỗi property (noUncheckedIndexedAccess).
function projectAt(results: Entry[], index: number, root: string) {
  const project = results[index]?.[1].projects[root];
  if (project === undefined) {
    throw new Error(`Missing project ${root} (result ${index})`);
  }
  return project;
}

describe('createNodes', () => {
  it('infers a test target for a vitest config and skips a root orchestrator config', async () => {
    // Dựng fixture tạm cho root orchestrator config để kiểm tra cả hai nhánh.
    const fixtureRoot = createFixtureWorkspace();
    writeFileSync(
      join(fixtureRoot, 'vitest.config.mts'),
      `import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: ['**/vitest.config.{mjs,js,ts,mts}'],
  },
});
`,
    );
    // Bắt chước project lint thật: có project.json nên plugin chấp nhận root.
    mkdirSync(join(fixtureRoot, 'tools/plugins/nx/lint'), { recursive: true });
    writeFileSync(
      join(fixtureRoot, 'tools/plugins/nx/lint/project.json'),
      '{}',
    );
    writeFileSync(
      join(fixtureRoot, 'tools/plugins/nx/lint/vitest.config.mts'),
      `import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  test: {
    name: '@fixture/lint',
  },
});
`,
    );
    const results = (await createNodes[1](
      ['vitest.config.mts', 'tools/plugins/nx/lint/vitest.config.mts'],
      {},
      createContext(fixtureRoot),
    )) as Entry[];

    const byFile = new Map(results);
    // The root config aggregates tools via `test.projects`: orchestrator only.
    expect(byFile.get('vitest.config.mts')?.projects).toEqual({});

    const project = byFile.get('tools/plugins/nx/lint/vitest.config.mts')
      ?.projects['tools/plugins/nx/lint'];
    const test = project?.targets.test as
      | { command: string; options?: { cwd?: string }; cache?: boolean }
      | undefined;
    expect(test?.command).toBe('vitest run');
    expect(test?.options?.cwd).toBe('tools/plugins/nx/lint');
    expect(test?.cache).toBe(true);
  });

  it('infers an e2e-test target for a vitest config under the e2e directory', async () => {
    const fixtureRoot = createFixtureWorkspace();
    mkdirSync(join(fixtureRoot, 'e2e/web-login'), { recursive: true });
    writeFileSync(join(fixtureRoot, 'e2e/web-login/project.json'), '{}');
    writeFileSync(
      join(fixtureRoot, 'e2e/web-login/vitest.config.mts'),
      `export default { root: import.meta.dirname };
`,
    );
    const results = (await createNodes[1](
      ['e2e/web-login/vitest.config.mts'],
      {},
      createContext(fixtureRoot),
    )) as Entry[];

    const byFile = new Map(results);
    const project = byFile.get('e2e/web-login/vitest.config.mts')?.projects[
      'e2e/web-login'
    ];
    const e2eTest = project?.targets['e2e-test'] as
      { command: string; options?: { cwd?: string } } | undefined;
    expect(e2eTest?.command).toBe('vitest run');
    expect(e2eTest?.options?.cwd).toBe('e2e/web-login');
    expect(project?.targets.test).toBeUndefined();
  });

  it('infers a go test target with static inputs from a go.mod path', async () => {
    const results = (await createNodes[1](
      // Nhánh tĩnh không đọc nội dung manifest nên đường dẫn chỉ cần đúng root.
      ['tools/plugins/nx/golang/go.mod'],
      {},
      createContext(),
    )) as Entry[];

    const test = projectAt(results, 0, 'tools/plugins/nx/golang').targets
      .test as Record<string, unknown>;
    expect(test.command).toBe('go test ./...');
    expect(test.options).toEqual({ cwd: 'tools/plugins/nx/golang' });
    expect(test.cache).toBe(true);
    expect(test.outputs).toEqual([]);
    expect(test.inputs).toEqual([
      'default',
      '{projectRoot}/go.mod',
      '{workspaceRoot}/go.work',
    ]);
    expect((test.metadata as { technologies: string[] }).technologies).toEqual([
      'go',
    ]);
  });

  it('infers a cargo test target with static inputs from a Cargo.toml path', async () => {
    const results = (await createNodes[1](
      ['tools/plugins/nx/rust/Cargo.toml'],
      {},
      createContext(),
    )) as Entry[];

    const test = projectAt(results, 0, 'tools/plugins/nx/rust').targets
      .test as Record<string, unknown>;
    expect(test.command).toBe('cargo test');
    expect(test.options).toEqual({ cwd: 'tools/plugins/nx/rust' });
    expect(test.cache).toBe(true);
    // Cargo artifacts live in the shared workspace `target/`: no outputs.
    expect(test.outputs).toEqual([]);
    expect(test.inputs).toEqual([
      'default',
      '{projectRoot}/Cargo.toml',
      '{workspaceRoot}/Cargo.lock',
    ]);
    expect((test.metadata as { technologies: string[] }).technologies).toEqual([
      'cargo',
    ]);
  });

  it('skips manifests at the workspace root when root has no project.json', async () => {
    const results = (await createNodes[1](
      ['go.mod', 'Cargo.toml'],
      {},
      createContext(createFixtureWorkspace()),
    )) as Entry[];

    expect(results[0]?.[1].projects).toEqual({});
    expect(results[1]?.[1].projects).toEqual({});
  });

  it('skips manifests at the workspace root even when the root is a declared project', async () => {
    const fixtureRoot = createFixtureWorkspace();
    writeFileSync(join(fixtureRoot, 'project.json'), '{}');
    const results = (await createNodes[1](
      ['go.mod', 'Cargo.toml'],
      {},
      createContext(fixtureRoot),
    )) as Entry[];

    expect(results[0]?.[1].projects).toEqual({});
    expect(results[1]?.[1].projects).toEqual({});
  });

  it('infers a cargo test target for a workspace-member manifest outside declared projects', async () => {
    const fixtureRoot = createFixtureWorkspace();
    writeFileSync(join(fixtureRoot, 'project.json'), '{}');
    mkdirSync(join(fixtureRoot, 'tools/preview/ingress'), { recursive: true });
    const results = (await createNodes[1](
      ['tools/preview/ingress/Cargo.toml'],
      {},
      createContext(fixtureRoot),
    )) as Entry[];

    const test = projectAt(results, 0, 'tools/preview/ingress').targets
      .test as Record<string, unknown>;
    expect(test.command).toBe('cargo test');
    expect(test.options).toEqual({ cwd: 'tools/preview/ingress' });
  });

  it('infers an opengrep rule test target from the .opengrep project marker', async () => {
    const results = (await createNodes[1](
      ['.opengrep/project.json'],
      {},
      createContext(),
    )) as Entry[];

    const test = projectAt(results, 0, '.opengrep').targets.test as Record<
      string,
      unknown
    >;
    expect(test.command).toMatch(/^node -e '.+' \.\.\/\.toolchains\/opengrep$/);
    expect(test.command).toContain('--config","rules","tests","--json');
    expect(test.options).toEqual({ cwd: '.opengrep' });
    expect(test.cache).toBe(true);
    expect(test.outputs).toEqual([]);
    expect(test.inputs).toEqual(['default', '{workspaceRoot}/toolchain.yaml']);
    expect((test.metadata as { technologies: string[] }).technologies).toEqual([
      'opengrep',
    ]);
  });

  it('skips the opengrep marker nested inside an existing project', async () => {
    // `.opengrep` là project độc lập chỉ khi nó không nằm trong project khác;
    // marker lồng trong apps/demo thuộc sở hữu project đó.
    const fixtureRoot = createFixtureWorkspace();
    mkdirSync(join(fixtureRoot, 'apps/demo/.opengrep'), { recursive: true });
    writeFileSync(join(fixtureRoot, 'apps/demo/project.json'), '{}');
    writeFileSync(join(fixtureRoot, 'apps/demo/.opengrep/project.json'), '{}');
    const results = (await createNodes[1](
      ['apps/demo/.opengrep/project.json'],
      {},
      createContext(fixtureRoot),
    )) as Entry[];

    expect(results[0]?.[1].projects).toEqual({});
  });

  it('keeps results aligned with input file order across go/rust/vitest/opengrep branches', async () => {
    const results = (await createNodes[1](
      [
        'tools/plugins/nx/golang/go.mod',
        'tools/plugins/nx/lint/vitest.config.mts',
        'tools/plugins/nx/rust/Cargo.toml',
        '.opengrep/project.json',
      ],
      {},
      createContext(),
    )) as Entry[];

    expect(results).toHaveLength(4);
    expect(results[0]?.[0]).toBe('tools/plugins/nx/golang/go.mod');
    expect(
      projectAt(results, 0, 'tools/plugins/nx/golang').targets.test,
    ).toMatchObject({ command: 'go test ./...' });
    expect(
      projectAt(results, 1, 'tools/plugins/nx/lint').targets.test,
    ).toMatchObject({
      command: 'vitest run',
    });
    expect(
      projectAt(results, 2, 'tools/plugins/nx/rust').targets.test,
    ).toMatchObject({
      command: 'cargo test',
    });
    expect(projectAt(results, 3, '.opengrep').targets.test).toMatchObject({
      options: { cwd: '.opengrep' },
    });
  });
});
