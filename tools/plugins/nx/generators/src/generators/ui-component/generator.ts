import {
  formatFiles,
  generateFiles,
  joinPathFragments,
  names,
  type Tree,
} from '@nx/devkit';

import {
  filesDir,
  registerStorybookDependency,
  registerTsPath,
  writeProjectConfigs,
} from '../../utils/configs';

export interface UiComponentOptions {
  name: string;
  description: string;
}

/**
 * Scaffold một UI primitive tại libs/ui/primitives/&lt;name&gt; theo quy ước của
 * ui-button: SFC + test happy-dom + stories CSF3 + shim `.vue`, project
 * project.json-only tham chiếu ui-foundation.
 * @param tree - Cây file ảo của Nx.
 * @param options - Tên primitive (kebab-case) và mô tả project metadata.
 */
export default async function uiComponentGenerator(
  tree: Tree,
  options: UiComponentOptions,
): Promise<void> {
  const { className } = names(options.name);
  const root = joinPathFragments('libs/ui/primitives', options.name);
  const importName = `@workspace/ui-${options.name}`;

  writeProjectConfigs(tree, root, {
    projectName: `ui-${options.name}`,
    description: options.description,
    tags: ['kind:ui'],
    vitestName: importName,
    environment: 'happy-dom',
    vue: true,
    domLib: true,
    references: ['../../../foundation/ui-foundation/tsconfig.lib.json'],
    libInclude: ['src/**/*.ts', 'src/**/*.vue'],
    libExclude: ['vitest.config.mts', 'src/**/*.test.ts'],
  });

  generateFiles(tree, filesDir(import.meta.url), root, {
    tmpl: '',
    name: options.name,
    className,
  });

  registerTsPath(tree, importName, `./${root}/src/index.ts`);

  // Storybook thu stories bằng glob nên cạnh storybook → component phải khai
  // báo tường minh, nếu không `nx affected` bỏ qua browser test của component.
  registerStorybookDependency(tree, `ui-${options.name}`);

  await formatFiles(tree);
}
