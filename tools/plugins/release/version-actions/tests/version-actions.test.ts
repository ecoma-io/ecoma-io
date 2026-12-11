import type {
  ProjectGraph,
  ProjectGraphProjectNode,
} from 'nx/src/config/project-graph';
import type { Tree } from 'nx/src/generators/tree';
import { describe, expect, it } from 'vitest';
import VersionsManifestVersionActions, {
  VERSIONS_MANIFEST_PATH,
} from '../src/version-actions';

class TreeDouble {
  private readonly files = new Map<string, string>();

  constructor(initial: Record<string, string> = {}) {
    for (const [path, content] of Object.entries(initial)) {
      this.files.set(path, content);
    }
  }

  read(path: string): string | null {
    return this.files.get(path) ?? null;
  }

  write(path: string, content: string): void {
    this.files.set(path, content);
  }

  snapshot(path: string): string | undefined {
    return this.files.get(path);
  }
}

type Harness = {
  tree: TreeDouble;
  actions: VersionsManifestVersionActions;
};

const PROJECT_NAME = 'console-site';

type CtorArgs = ConstructorParameters<typeof VersionsManifestVersionActions>;

function createHarness(manifestContent?: string): Harness {
  const tree = new TreeDouble(
    manifestContent === undefined
      ? {}
      : { [VERSIONS_MANIFEST_PATH]: manifestContent },
  );
  const projectGraphNode = {
    name: PROJECT_NAME,
    data: { root: 'apps/webs/console-site' },
  } as unknown as ProjectGraphProjectNode;
  const actions = new VersionsManifestVersionActions(
    {
      name: 'apps',
      projects: [PROJECT_NAME],
      resolvedVersionPlans: false,
    } as CtorArgs[0],
    projectGraphNode,
    {} as CtorArgs[2],
  );
  return { tree, actions };
}

const INITIAL_MANIFEST = `{
  "console-site": "1.2.3",
  "home-site": "0.9.0"
}
`;

describe('readCurrentVersionFromSourceManifest', () => {
  it('returns the project version and the manifest path', async () => {
    const { tree, actions } = createHarness(INITIAL_MANIFEST);

    const result = await actions.readCurrentVersionFromSourceManifest(
      tree as unknown as Tree,
    );

    expect(result).toEqual({
      currentVersion: '1.2.3',
      manifestPath: VERSIONS_MANIFEST_PATH,
    });
  });

  it('throws an actionable error when the manifest is missing', async () => {
    const { tree, actions } = createHarness();

    await expect(
      actions.readCurrentVersionFromSourceManifest(tree as unknown as Tree),
    ).rejects.toThrow(/versions\.json.*missing at the workspace root/);
  });

  it('throws an actionable error when the project has no manifest entry', async () => {
    const { tree, actions } = createHarness('{"home-site": "1.0.0"}');

    await expect(
      actions.readCurrentVersionFromSourceManifest(tree as unknown as Tree),
    ).rejects.toThrow(new RegExp(`no entry for project "${PROJECT_NAME}"`));
  });

  it('throws when the manifest is not valid JSON', async () => {
    const { tree, actions } = createHarness('{not json');

    await expect(
      actions.readCurrentVersionFromSourceManifest(tree as unknown as Tree),
    ).rejects.toThrow(/Cannot parse the versions\.json manifest/);
  });

  it('throws when the manifest is not a JSON object', async () => {
    const { tree, actions } = createHarness('["console-site"]');

    await expect(
      actions.readCurrentVersionFromSourceManifest(tree as unknown as Tree),
    ).rejects.toThrow(/must be a JSON object/);
  });

  it('throws when an entry value is not a version string', async () => {
    const { tree, actions } = createHarness(
      '{"console-site": 1, "home-site": "1.0.0"}',
    );

    await expect(
      actions.readCurrentVersionFromSourceManifest(tree as unknown as Tree),
    ).rejects.toThrow(/entry for project "console-site" must be a semver/);
  });
});

describe('readCurrentVersionFromRegistry', () => {
  it('resolves to null so the registry resolver is never consulted', async () => {
    const { actions } = createHarness(INITIAL_MANIFEST);

    await expect(actions.readCurrentVersionFromRegistry()).resolves.toBeNull();
  });
});

describe('readCurrentVersionOfDependency', () => {
  it('returns the dependency version when the manifest has its entry', async () => {
    const { tree, actions } = createHarness(INITIAL_MANIFEST);

    const result = await actions.readCurrentVersionOfDependency(
      tree as unknown as Tree,
      {} as unknown as ProjectGraph,
      'home-site',
    );

    expect(result).toEqual({
      currentVersion: '0.9.0',
      dependencyCollection: null,
    });
  });

  it('returns null for a dependency missing from the manifest', async () => {
    const { tree, actions } = createHarness(INITIAL_MANIFEST);

    const result = await actions.readCurrentVersionOfDependency(
      tree as unknown as Tree,
      {} as unknown as ProjectGraph,
      'unknown-project',
    );

    expect(result).toEqual({
      currentVersion: null,
      dependencyCollection: null,
    });
  });
});

describe('updateProjectVersion', () => {
  it('writes the new version and preserves sibling entries and formatting', async () => {
    const { tree, actions } = createHarness(INITIAL_MANIFEST);

    const logs = await actions.updateProjectVersion(
      tree as unknown as Tree,
      '2.0.0',
    );

    expect(logs).toEqual([
      `✍️  New version 2.0.0 written to ${VERSIONS_MANIFEST_PATH} for project ${PROJECT_NAME}`,
    ]);
    expect(tree.snapshot(VERSIONS_MANIFEST_PATH)).toBe(`{
  "console-site": "2.0.0",
  "home-site": "0.9.0"
}
`);
  });

  it('adds the entry when the project is missing from the manifest', async () => {
    const { tree, actions } = createHarness('{"home-site": "1.0.0"}');

    await actions.updateProjectVersion(tree as unknown as Tree, '1.1.0');

    expect(tree.snapshot(VERSIONS_MANIFEST_PATH)).toBe(`{
  "home-site": "1.0.0",
  "console-site": "1.1.0"
}
`);
  });
});

describe('updateProjectDependencies', () => {
  it('reports no manifest dependency updates', async () => {
    const { actions } = createHarness(INITIAL_MANIFEST);

    await expect(actions.updateProjectDependencies()).resolves.toEqual([]);
  });
});

describe('validManifestFilenames', () => {
  it('declares the versions manifest so the disk resolver is usable', () => {
    const { actions } = createHarness(INITIAL_MANIFEST);

    expect(actions.validManifestFilenames).toEqual([VERSIONS_MANIFEST_PATH]);
  });
});
