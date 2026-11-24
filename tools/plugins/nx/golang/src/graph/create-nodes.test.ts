import type { CreateNodesContext } from '@nx/devkit';
import { afterEach, describe, expect, it } from 'vitest';
import { createTempFixture } from '@ecoma-io/test-utils';
import * as pluginIndex from '../../index';
import { createNodes } from './create-nodes';
import { hasMainPackage } from './create-nodes/has-main-package';

const fixtures: { cleanup(): void }[] = [];

function createFixture(files: Record<string, string>): string {
  const fixture = createTempFixture({ files, prefix: 'nx-plugin-golang-' });
  fixtures.push(fixture);
  return fixture.dir;
}

function contextFor(workspaceRoot: string): CreateNodesContext {
  return {
    workspaceRoot,
    nxJsonConfiguration: {},
  };
}

async function runCreateNodes(
  workspaceRoot: string,
  configFiles: string[],
): Promise<
  Record<string, { name?: string; root?: string; projectType?: string }>
> {
  const results = await createNodes[1](
    configFiles,
    undefined,
    contextFor(workspaceRoot),
  );
  return Object.fromEntries(
    results.flatMap(([, value]) => Object.entries(value.projects ?? {})),
  );
}

afterEach(() => {
  for (const fixture of fixtures.splice(0)) {
    fixture.cleanup();
  }
});

describe('index', () => {
  it('re-exports the plugin entry points', () => {
    expect(pluginIndex.createNodes).toBe(createNodes);
  });
});

describe('createNodes', () => {
  it('matches all go.mod files', () => {
    expect(createNodes[0]).toEqual('**/go.mod');
  });

  it('registers an application for a go.mod with package main', async () => {
    const root = createFixture({
      'apps/api/go.mod': 'module example.com/apps/api\n\ngo 1.26\n',
      'apps/api/main.go': 'package main\n\nfunc main() {}\n',
    });

    const projects = await runCreateNodes(root, ['apps/api/go.mod']);

    expect(projects).toEqual({
      'apps/api': { name: 'api', root: 'apps/api', projectType: 'application' },
    });
  });

  it('registers a library for a go.mod without package main', async () => {
    const root = createFixture({
      'libs/utils/go.mod': 'module example.com/libs/utils\n\ngo 1.26\n',
      'libs/utils/utils.go': 'package utils\n\nfunc Helper() {}\n',
    });

    const projects = await runCreateNodes(root, ['libs/utils/go.mod']);

    expect(projects).toEqual({
      'libs/utils': {
        name: 'utils',
        root: 'libs/utils',
        projectType: 'library',
      },
    });
  });

  it('detects package main in cmd/<name>/main.go', async () => {
    const root = createFixture({
      'apps/my-app/go.mod': 'module example.com/my-app\n\ngo 1.26\n',
      'apps/my-app/cmd/my-app/main.go': 'package main\n\nfunc main() {}\n',
    });

    const projects = await runCreateNodes(root, ['apps/my-app/go.mod']);

    expect(projects['apps/my-app']?.projectType).toBe('application');
  });

  it('does not create a project for a root go.mod without project.json', async () => {
    const root = createFixture({
      'go.mod': 'module example.com/repo\n\ngo 1.26\n',
    });

    const projects = await runCreateNodes(root, ['./go.mod']);

    expect(projects).toEqual({});
  });

  it('creates a project for a root go.mod when project.json exists', async () => {
    const root = createFixture({
      'go.mod': 'module example.com/repo\n\ngo 1.26\n',
      'project.json': '{}',
      'main.go': 'package main\n\nfunc main() {}\n',
    });

    const projects = await runCreateNodes(root, ['./go.mod']);

    expect(projects).toEqual({
      '.': { name: undefined, root: '.', projectType: 'application' },
    });
  });

  it('derives the project name from the last path segment', async () => {
    const root = createFixture({
      'services/nested/worker/go.mod': 'module example.com/worker\n\ngo 1.26\n',
      'services/nested/worker/worker.go': 'package worker\n',
    });

    const projects = await runCreateNodes(root, [
      'services/nested/worker/go.mod',
    ]);

    expect(projects['services/nested/worker']?.name).toBe('worker');
  });
});

describe('hasMainPackage', () => {
  it('returns false when the project path does not exist', () => {
    expect(hasMainPackage('/does-not-exist', 'apps/api', 'api')).toBe(false);
  });

  it('returns false when no common main file exists', () => {
    const root = createFixture({ 'libs/utils/utils.go': 'package utils\n' });
    expect(hasMainPackage(root, 'libs/utils', 'utils')).toBe(false);
  });

  it('returns false when a main file exists but declares another package', () => {
    const root = createFixture({ 'libs/utils/main.go': 'package utils\n' });
    expect(hasMainPackage(root, 'libs/utils', 'utils')).toBe(false);
  });

  it.each(['cmd.go', 'app.go', 'server.go'])(
    'returns true when %s declares package main',
    (file) => {
      const root = createFixture({
        [`libs/utils/${file}`]: 'package main\n',
      });
      expect(hasMainPackage(root, 'libs/utils', 'utils')).toBe(true);
    },
  );

  it('returns true when {projectName}.go declares package main', () => {
    const root = createFixture({ 'libs/utils/utils.go': 'package main\n' });
    expect(hasMainPackage(root, 'libs/utils', 'utils')).toBe(true);
  });
});
