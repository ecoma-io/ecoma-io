import {
  formatFiles,
  generateFiles,
  joinPathFragments,
  type Tree,
} from '@nx/devkit';

import {
  TS_CONFIG_EXCLUDE,
  filesDir,
  writeProjectConfigs,
} from '../../utils/configs';

export interface CliOptions {
  name: string;
  description: string;
}

/**
 * Scaffold một CLI project (citty) tại tools/cli/&lt;name&gt;.
 * @param tree - Cây file ảo của Nx.
 * @param options - Tên CLI (kebab-case) và mô tả English cho meta của app.
 */
export default async function cliGenerator(
  tree: Tree,
  options: CliOptions,
): Promise<void> {
  const root = joinPathFragments('tools/cli', options.name);

  writeProjectConfigs(tree, root, {
    projectName: `${options.name}-cli`,
    description: options.description,
    tags: ['kind:tooling'],
    vitestName: `@workspace/${options.name}`,
    environment: 'node',
    libInclude: ['src/**/*.ts', 'index.ts'],
    libExclude: TS_CONFIG_EXCLUDE,
  });

  generateFiles(tree, filesDir(import.meta.url), root, {
    tmpl: '',
    name: options.name,
    description: options.description,
  });

  await formatFiles(tree);
}
