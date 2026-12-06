import type {
  CreateDependenciesContext,
  ProjectConfiguration,
  ProjectFileMap,
  RawProjectGraphDependency,
} from '@nx/devkit';
// Value import: tại runtime vi.mock thay thế module, nên import này resolve
// tới DependencyType được mock, cùng object mà code under test tiêu thụ.
import { DependencyType } from '@nx/devkit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as goBridge from '../utils/go-bridge';
import { createDependencies } from './create-dependencies';

// Getter instead of a plain value so tests can swap the workspace root
// (upstream tests do the same against the @nx/devkit singleton).
const workspaceRootState = vi.hoisted(() => ({ value: '/tmp/proj' }));

vi.mock('@nx/devkit', () => ({
  DependencyType: { static: 'static' },
  get workspaceRoot() {
    return workspaceRootState.value;
  },
}));

vi.mock('fs', () => ({
  readFileSync: vi
    .fn()
    .mockReturnValue('import (\n\t"fmt"\n\t"proj/datalayer"\n)'),
}));

vi.mock('../utils/go-bridge', () => ({
  getGoModules: vi
    .fn()
    .mockReturnValue(
      '{ "Path": "proj/api", "Dir": "/tmp/proj/apps/api" }\n' +
        '{ "Path": "proj/datalayer", "Dir": "/tmp/proj/libs/data-layer" }',
    ),
  parseGoList: vi.fn().mockReturnValue(['fmt', 'proj/datalayer']),
}));

describe('createDependencies', () => {
  const projects: Record<string, ProjectConfiguration> = {
    api: { root: 'apps/api' },
    datalayer: { root: 'libs/data-layer' },
  };
  const projectFileMap: ProjectFileMap = {
    api: [
      { file: 'api.go', hash: '' },
      { file: 'config.go', hash: '' },
      { file: 'config.yml', hash: '' },
    ],
  };
  const validContext = {
    filesToProcess: { projectFileMap, nonProjectFiles: [] },
    projects: projects,
  } as unknown as CreateDependenciesContext;

  const expectedDependencies: RawProjectGraphDependency[] = [
    {
      source: 'api',
      target: 'datalayer',
      type: DependencyType.static,
      sourceFile: 'api.go',
    },
    {
      source: 'api',
      target: 'datalayer',
      type: DependencyType.static,
      sourceFile: 'config.go',
    },
  ];

  afterEach(() => {
    vi.clearAllMocks();
    workspaceRootState.value = '/tmp/proj';
  });

  it('creates static dependencies between projects sharing Go imports', async () => {
    const dependencies = await createDependencies(undefined, validContext);
    expect(dependencies).toEqual(expectedDependencies);
  });

  it('resolves imports to the deepest matching nested module', async () => {
    vi.mocked(goBridge.getGoModules).mockReturnValueOnce(
      '{ "Path": "proj", "Dir": "/tmp/proj/apps/store" }\n' +
        '{ "Path": "proj/api", "Dir": "/tmp/proj/apps/api" }',
    );
    vi.mocked(goBridge.parseGoList).mockReturnValueOnce([
      'proj/api/util',
      'proj/store',
    ]);
    const nestedContext = {
      filesToProcess: {
        projectFileMap: { api: [{ file: 'api.go', hash: '' }] },
        nonProjectFiles: [],
      },
      projects: { api: { root: 'apps/api' }, store: { root: 'apps/store' } },
    } as unknown as CreateDependenciesContext;

    const dependencies = await createDependencies(undefined, nestedContext);

    // 'proj/api/util' phải khớp module 'proj/api' (path dài nhất), không
    // phải 'proj', ngược lại import của module lồng bị gắn nhầm vào cha.
    expect(dependencies).toEqual([
      {
        source: 'api',
        target: 'api',
        type: DependencyType.static,
        sourceFile: 'api.go',
      },
      {
        source: 'api',
        target: 'store',
        type: DependencyType.static,
        sourceFile: 'api.go',
      },
    ]);
  });

  it('resolves imports when the workspace root is a Windows path', async () => {
    workspaceRootState.value = 'C:\\tmp\\proj';
    vi.mocked(goBridge.getGoModules).mockReturnValueOnce(
      '{ "Path": "proj/api", "Dir": "/tmp/proj/apps/api" }\n' +
        '{ "Path": "proj/datalayer", "Dir": "C:\\\\tmp\\\\proj\\\\libs\\\\data-layer" }',
    );
    const dependencies = await createDependencies(undefined, validContext);
    expect(dependencies).toEqual(expectedDependencies);
  });

  it('does not run Go when there is no file to process', async () => {
    const dependencies = await createDependencies(undefined, {
      filesToProcess: { projectFileMap: {}, nonProjectFiles: [] },
    } as unknown as CreateDependenciesContext);
    expect(goBridge.getGoModules).not.toHaveBeenCalled();
    expect(dependencies).toEqual([]);
  });

  it('returns no dependencies when Go modules cannot be listed', async () => {
    vi.mocked(goBridge.getGoModules).mockReturnValueOnce('');
    const dependencies = await createDependencies(undefined, validContext);
    expect(goBridge.getGoModules).toHaveBeenCalledWith('/tmp/proj', false);
    expect(dependencies).toEqual([]);
  });

  it('skips the Go dependency check when the option is set', async () => {
    await createDependencies({ skipGoDependencyCheck: true }, validContext);
    expect(goBridge.getGoModules).toHaveBeenCalledWith('/tmp/proj', true);
  });

  it('throws when Go modules cannot be computed and skipping is off', () => {
    vi.mocked(goBridge.getGoModules).mockImplementationOnce(() => {
      throw new Error('Command failed');
    });
    expect(() => createDependencies(undefined, validContext)).toThrow(
      'Command failed',
    );
  });
});
