import {
  formatFiles,
  generateFiles,
  joinPathFragments,
  type Tree,
} from '@nx/devkit';

import {
  TS_CONFIG_EXCLUDE,
  filesDir,
  registerTsPath,
  writeProjectConfigs,
} from '../../utils/configs';

export interface EslintPluginOptions {
  name: string;
  description: string;
}

/**
 * Scaffold một eslint-plugin project tại tools/plugins/eslint/&lt;name&gt;.
 * @param tree - Cây file ảo của Nx.
 * @param options - Tên plugin (không kèm tiền tố eslint-plugin-) và mô tả project metadata.
 */
export default async function eslintPluginGenerator(
  tree: Tree,
  options: EslintPluginOptions,
): Promise<void> {
  const root = joinPathFragments('tools/plugins/eslint', options.name);
  const projectName = `eslint-plugin-${options.name}`;

  writeProjectConfigs(tree, root, {
    projectName,
    description: options.description,
    tags: ['kind:tooling'],
    vitestName: projectName,
    environment: 'node',
    libInclude: ['src/**/*.ts', 'index.ts'],
    libExclude: TS_CONFIG_EXCLUDE,
  });

  generateFiles(tree, filesDir(import.meta.url), root, {
    tmpl: '',
    name: options.name,
  });

  registerTsPath(tree, projectName, `./${root}/index.ts`);

  await formatFiles(tree);
}
