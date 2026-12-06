import {
  createNodesFromFiles,
  type CreateNodesContext,
  type CreateNodesResult,
  type CreateNodesResultArray,
  type CreateNodes,
  type ProjectType,
} from '@nx/devkit';
import { dirname } from 'node:path';

import { isRootProject } from '@workspace/nx-plugin-shared';

import { GO_MOD_FILE } from '../constants';
import { hasMainPackage } from './create-nodes/has-main-package';

export const createNodes: CreateNodes = [
  `**/${GO_MOD_FILE}`,
  async (
    configFiles: readonly string[],
    _options,
    context: CreateNodesContext,
  ): Promise<CreateNodesResultArray> =>
    createNodesFromFiles(
      (configFile, _options, context) =>
        createNodesInternal(configFile, context),
      configFiles,
      undefined,
      context,
    ),
];

const createNodesInternal = (
  configFilePath: string,
  context: CreateNodesContext,
): CreateNodesResult => {
  const projectRoot = dirname(configFilePath);

  if (!isRootProject(context.workspaceRoot, projectRoot)) {
    return { projects: {} };
  }

  const projectName =
    projectRoot === '.' ? undefined : projectRoot.split(/[/\\]/).pop();

  const isApplication = hasMainPackage(
    context.workspaceRoot,
    projectRoot,
    projectName,
  );
  const projectType: ProjectType = isApplication ? 'application' : 'library';

  return {
    projects: {
      [projectRoot]: {
        root: projectRoot,
        name: projectName,
        projectType,
      },
    },
  };
};
