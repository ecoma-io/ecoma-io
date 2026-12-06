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

// Target `prepare` (`nuxt prepare`) cho mọi project có `nuxt.config.*`.
// Targets là config object thuần: không đọc nội dung config ở graph time
// nên không cần PluginCache.
const nuxtConfigGlob = '**/nuxt.config.{ts,js,mjs,mts}';

type StaticBranch = {
  targets: Record<string, TargetConfiguration>;
};

const buildPrepareTarget = (projectRoot: string): TargetConfiguration => ({
  command: 'nuxt prepare',
  options: { cwd: projectRoot },
  // `.nuxt/` (generated, gitignored) là output thật của `nuxt prepare`,
  // không đưa vào inputs/outputs được vì Nx hash input từ file map của git.
  // Chạy không cache mỗi lần để `.nuxt` luôn tươi.
  cache: false,
  metadata: {
    technologies: ['nuxt'],
    description: 'Generate Nuxt .nuxt types and configs',
    help: {
      command: 'nuxt prepare --help',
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
          prepare: buildPrepareTarget(projectRoot),
        })),
      configFilePaths,
      options,
      context,
    );
  },
];
