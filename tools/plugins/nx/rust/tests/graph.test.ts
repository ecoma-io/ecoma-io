import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { CreateDependenciesContext, CreateNodesContext } from '@nx/devkit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTempFixture } from '@workspace/test-utils';
import { createDependencies, createNodes } from '../src/graph';
import type { CargoMetadata } from '../src/models/cargo-metadata';

// Lớp `execSync` để `cargo metadata` luôn đọc từ fixture, bất kể máy có cài
// cargo hay không.
const metadataQueue: CargoMetadata[] = [];

vi.mock('node:child_process', () => ({
  execSync: vi.fn(() => {
    const metadata = metadataQueue.shift();
    if (!metadata) {
      throw new Error('cargo metadata failed');
    }
    return JSON.stringify(metadata);
  }),
}));

function fixtureMetadata(packages: CargoMetadata['packages']): CargoMetadata {
  return {
    packages,
    workspace_members: [],
    resolve: { nodes: [], root: '' },
    target_directory: '',
    version: 1,
    workspace_root: '',
    metadata: { docs: { rs: { 'all-features': false } } },
  };
}

function contextFor(workspaceRoot: string): CreateNodesContext {
  return { workspaceRoot, nxJsonConfiguration: {} };
}

function dependenciesContextFor(
  workspaceRoot: string,
  projects: CreateDependenciesContext['projects'],
  externalNodes: CreateDependenciesContext['externalNodes'],
): CreateDependenciesContext {
  return {
    workspaceRoot,
    nxJsonConfiguration: {},
    projects,
    externalNodes,
    filesToProcess: { projectFileMap: {}, nonProjectFileMap: {} },
  } as unknown as CreateDependenciesContext;
}

/**
 * @returns Đường dẫn fixture root vừa tạo.
 */
function createFixtureRoot(): string {
  return createTempFixture({ prefix: 'nx-plugin-rust-', files: {} }).dir;
}

afterEach(() => {
  metadataQueue.length = 0;
  vi.clearAllMocks();
});

describe('createNodes', () => {
  it('registers one project per workspace crate and skips external packages', async () => {
    const root = createFixtureRoot();
    mkdirSync(join(root, 'apps/api'), { recursive: true });
    mkdirSync(join(root, 'libs/core'), { recursive: true });
    mkdirSync(join(root, 'orphan'), { recursive: true });

    metadataQueue.push(
      fixtureMetadata([
        {
          name: 'api',
          version: '0.1.0',
          manifest_path: join(root, 'apps/api', 'Cargo.toml'),
          source: null,
          dependencies: [{ name: 'core', path: join(root, 'libs/core') }],
        },
        {
          name: 'core',
          version: '0.1.0',
          manifest_path: join(root, 'libs/core', 'Cargo.toml'),
          source: null,
          dependencies: [
            {
              name: 'serde',
              source: 'registry+https://github.com/rust-lang/crates.io-index',
            },
          ],
        },
        // External package: chỉ góp external nodes, không thành project.
        {
          name: 'serde',
          version: '1.0.200',
          manifest_path: '/elsewhere/serde/Cargo.toml',
          source: 'registry+https://github.com/rust-lang/crates.io-index',
          dependencies: [],
        },
      ] as unknown as CargoMetadata['packages']),
    );

    const results = await createNodes[1](
      ['apps/api/Cargo.toml', 'libs/core/Cargo.toml', 'orphan/Cargo.toml'],
      {},
      contextFor(root),
    );

    expect(results.map(([file]) => file)).toEqual([
      'apps/api/Cargo.toml',
      'libs/core/Cargo.toml',
      'orphan/Cargo.toml',
    ]);
    const projects = Object.fromEntries(
      results.flatMap(([, r]) => Object.entries(r.projects ?? {})),
    );
    expect(projects).toEqual({
      'apps/api': { root: 'apps/api', name: 'api' },
      'libs/core': { root: 'libs/core', name: 'core' },
    });
    // Manifest không ứng với package nào trong metadata nên kết quả rỗng.
    expect(results[2]?.[1].projects).toEqual({});

    const externalNodes = Object.fromEntries(
      results.flatMap(([, r]) => Object.entries(r.externalNodes ?? {})),
    );
    expect(externalNodes).toEqual({
      'cargo:serde': {
        type: 'cargo',
        name: 'cargo:serde',
        data: { packageName: 'serde', version: '1.0.200' },
      },
    });
  });

  it('registers a workspace-root crate under the root "."', async () => {
    const root = createFixtureRoot();

    metadataQueue.push(
      fixtureMetadata([
        {
          name: 'root-crate',
          version: '0.1.0',
          manifest_path: join(root, 'Cargo.toml'),
          source: null,
          dependencies: [],
        },
      ] as unknown as CargoMetadata['packages']),
    );

    const results = await createNodes[1](['Cargo.toml'], {}, contextFor(root));

    expect(results[0]?.[1].projects).toEqual({
      '.': { root: '.', name: 'root-crate' },
    });
  });

  it('returns empty results when cargo metadata fails', async () => {
    // Không nạp metadata nào nên execSync ném lỗi và cargoMetadata trả null.
    const root = createFixtureRoot();
    mkdirSync(join(root, 'crates/x'), { recursive: true });

    const results = await createNodes[1](
      ['crates/x/Cargo.toml'],
      {},
      contextFor(root),
    );

    for (const [, result] of results) {
      expect(result.projects).toEqual({});
      expect(result.externalNodes).toEqual({});
    }
  });
});

describe('createDependencies', () => {
  it('creates static dependencies between workspace crates and external nodes', async () => {
    const root = createFixtureRoot();
    metadataQueue.push(
      fixtureMetadata([
        {
          name: 'api',
          version: '0.1.0',
          manifest_path: join(root, 'apps/api/Cargo.toml'),
          dependencies: [
            { name: 'core', path: join(root, 'libs/core') },
            {
              name: 'serde',
              source: 'registry+https://github.com/rust-lang/crates.io-index',
            },
            // Dependency ngoài workspace mà không nằm trong externalNodes bị bỏ qua.
            { name: 'ghost', source: 'git+https://example.com/ghost' },
          ],
        },
      ] as unknown as CargoMetadata['packages']),
    );

    const dependencies = await createDependencies(
      {},
      dependenciesContextFor(
        root,
        {
          api: { root: 'apps/api', name: 'api' },
          core: { root: 'libs/core', name: 'core' },
        },
        {
          'cargo:serde': {
            type: 'cargo',
            name: 'cargo:serde',
            data: { packageName: 'serde', version: '1' },
          },
        },
      ),
    );

    expect(dependencies).toEqual([
      {
        type: 'static',
        source: 'api',
        target: 'core',
        sourceFile: join(root, 'apps/api/Cargo.toml'),
      },
      {
        type: 'static',
        source: 'api',
        target: 'cargo:serde',
        sourceFile: join(root, 'apps/api/Cargo.toml'),
      },
    ]);
  });

  it('returns no dependencies when cargo metadata fails', async () => {
    const dependencies = await createDependencies(
      {},
      dependenciesContextFor('/unused', {}, {}),
    );
    expect(dependencies).toEqual([]);
  });
});
