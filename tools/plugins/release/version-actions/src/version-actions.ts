import type { ProjectGraph } from 'nx/src/config/project-graph';
import type { Tree } from 'nx/src/generators/tree';
import { VersionActions } from 'nx/src/command-line/release/version/version-actions';

export const VERSIONS_MANIFEST_PATH = 'versions.json';

type VersionsManifest = Record<string, string>;

export default class VersionsManifestVersionActions extends VersionActions {
  validManifestFilenames: string[] = [VERSIONS_MANIFEST_PATH];

  override readCurrentVersionFromSourceManifest(
    tree: Tree,
  ): Promise<{ currentVersion: string; manifestPath: string } | null> {
    return settle(() => readProjectVersion(tree, this.projectGraphNode.name));
  }

  override readCurrentVersionFromRegistry(): Promise<{
    currentVersion: string;
    logText: string;
  } | null> {
    return Promise.resolve(null);
  }

  override readCurrentVersionOfDependency(
    tree: Tree,
    _projectGraph: ProjectGraph,
    dependencyProjectName: string,
  ): Promise<{
    currentVersion: string | null;
    dependencyCollection: string | null;
  }> {
    return settle(() => ({
      currentVersion: readVersionsManifest(tree)[dependencyProjectName] ?? null,
      dependencyCollection: null,
    }));
  }

  override updateProjectVersion(
    tree: Tree,
    newVersion: string,
  ): Promise<string[]> {
    return settle(() =>
      writeProjectVersion(tree, this.projectGraphNode.name, newVersion),
    );
  }

  override updateProjectDependencies(): Promise<string[]> {
    return Promise.resolve([]);
  }
}

function settle<T>(task: () => T): Promise<T> {
  try {
    return Promise.resolve(task());
  } catch (error) {
    if (error instanceof Error) {
      return Promise.reject(error);
    }
    return Promise.reject(new Error(String(error)));
  }
}

function readProjectVersion(
  tree: Tree,
  projectName: string,
): { currentVersion: string; manifestPath: string } {
  const currentVersion = readVersionsManifest(tree)[projectName];
  if (currentVersion === undefined) {
    throw new Error(missingEntryMessage(projectName));
  }
  return { currentVersion, manifestPath: VERSIONS_MANIFEST_PATH };
}

function writeProjectVersion(
  tree: Tree,
  projectName: string,
  newVersion: string,
): string[] {
  const versions = readVersionsManifest(tree);
  versions[projectName] = newVersion;
  tree.write(VERSIONS_MANIFEST_PATH, serializeVersions(versions));
  return [
    `✍️  New version ${newVersion} written to ${VERSIONS_MANIFEST_PATH} for project ${projectName}`,
  ];
}

function readVersionsManifest(tree: Tree): VersionsManifest {
  const content = tree.read(VERSIONS_MANIFEST_PATH, 'utf-8');
  if (content === null) {
    throw new Error(missingManifestMessage());
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    throw new Error(unparsableManifestMessage(error), { cause: error });
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(notAnObjectManifestMessage());
  }
  const versions: VersionsManifest = {};
  for (const [projectName, value] of Object.entries(parsed)) {
    if (typeof value !== 'string') {
      throw new Error(nonStringEntryMessage(projectName, value));
    }
    versions[projectName] = value;
  }
  return versions;
}

function serializeVersions(versions: VersionsManifest): string {
  return `${JSON.stringify(versions, null, 2)}\n`;
}

function missingManifestMessage(): string {
  return `The ${VERSIONS_MANIFEST_PATH} manifest is missing at the workspace root. Create it with an entry mapping each released project name to its current semver version, e.g. {"project-name": "1.0.0"}`;
}

function unparsableManifestMessage(error: unknown): string {
  const reason = error instanceof Error ? error.message : String(error);
  return `Cannot parse the ${VERSIONS_MANIFEST_PATH} manifest at the workspace root: ${reason}`;
}

function notAnObjectManifestMessage(): string {
  return `The ${VERSIONS_MANIFEST_PATH} manifest at the workspace root must be a JSON object mapping project names to semver version strings`;
}

function nonStringEntryMessage(projectName: string, value: unknown): string {
  return `The ${VERSIONS_MANIFEST_PATH} entry for project "${projectName}" must be a semver version string, got ${typeof value}`;
}

function missingEntryMessage(projectName: string): string {
  return `The ${VERSIONS_MANIFEST_PATH} manifest at the workspace root has no entry for project "${projectName}". Add "${projectName}": "<current semver version>" to it`;
}
