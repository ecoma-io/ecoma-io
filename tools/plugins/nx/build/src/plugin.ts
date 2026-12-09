import { combineGlobPatterns } from '@nx/devkit/internal';
import {
  type CreateNodes,
  type CreateNodesContext,
  type CreateNodesResult,
  createNodesFromFiles,
  type TargetConfiguration,
} from '@nx/devkit';
import { dirname } from 'node:path';

import {
  isInsideExistingProject,
  isRootProject,
} from '@workspace/nx-plugin-shared';

const nuxtConfigGlob = '**/nuxt.config.{ts,js,mjs,mts}';

const BUILD_ENVIRONMENTS = ['local', 'preview', 'staging', 'production'];
const DEFAULT_BUILD_ENVIRONMENT = 'production';

type StaticBranch = {
  targets: Record<string, TargetConfiguration>;
};

const buildBuildTarget = (projectRoot: string): TargetConfiguration => ({
  command: 'nuxt build',
  options: { cwd: projectRoot, env: { NITRO_PRESET: 'cloudflare_module' } },
  cache: true,
  outputs: ['{projectRoot}/.output'],
  configurations: Object.fromEntries(
    BUILD_ENVIRONMENTS.map((environment) => [
      environment,
      { command: `nuxt build --envName ${environment}` },
    ]),
  ),
  defaultConfiguration: DEFAULT_BUILD_ENVIRONMENT,
  metadata: {
    technologies: ['nuxt'],
    description: 'Build a Nuxt worker bundle for a deployment environment',
    help: {
      command: 'nuxt build --help',
      example: {},
    },
  },
});

const staticBranch = (
  configFile: string,
  context: CreateNodesContext,
  targets: (projectRoot: string) => StaticBranch['targets'],
): CreateNodesResult => {
  const projectRoot = dirname(configFile);
  if (
    !isRootProject(context.workspaceRoot, projectRoot) ||
    isInsideExistingProject(context.workspaceRoot, projectRoot)
  ) {
    return { projects: {} };
  }
  return {
    projects: {
      [projectRoot]: {
        root: projectRoot,
        targets: targets(projectRoot),
      },
    },
  };
};

export const createNodes: CreateNodes = [
  combineGlobPatterns([nuxtConfigGlob]),
  async (configFilePaths, options, context) => {
    return await createNodesFromFiles(
      (configFile) =>
        staticBranch(configFile, context, (projectRoot) => ({
          build: buildBuildTarget(projectRoot),
        })),
      configFilePaths,
      options,
      context,
    );
  },
];
