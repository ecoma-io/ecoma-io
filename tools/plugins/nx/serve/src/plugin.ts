import { combineGlobPatterns } from '@nx/devkit/internal';
import {
  detectPackageManager,
  getPackageManagerCommand,
  type CreateNodes,
  type CreateNodesContext,
  type CreateNodesResult,
  type CreateNodesResultArray,
  type TargetConfiguration,
} from '@nx/devkit';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

import { isRootProject } from '@workspace/nx-plugin-shared';

// Hai nhánh độc lập: config Storybook (`main.*`) và config Nuxt
// (`nuxt.config.*`). Glob gộp một lần; dispatch theo basename vì hai loại
// config không bao giờ trùng tên file.
const configGlob = combineGlobPatterns([
  '**/main.{ts,mts,js,mjs,cjs}',
  '**/nuxt.config.{ts,mts,js,mjs,cjs}',
]);
const SERVE_TARGET_NAME = 'serve';

export const createNodes: CreateNodes<object> = [
  configGlob,
  (configFilePaths, _options, context): CreateNodesResultArray => {
    const pmc = getPackageManagerCommand(
      detectPackageManager(context.workspaceRoot),
    );
    return configFilePaths.map((configFile) => [
      configFile,
      basename(configFile).startsWith('nuxt.config.')
        ? nuxtServeProjects(configFile, context, pmc)
        : storybookServeProjects(configFile, context, pmc),
    ]);
  },
];

// `main.*` là entry point cực phổ biến (app Vue/Nuxt, script Node...), nên chỉ
// tính là config Storybook khi nội dung tham chiếu `@storybook/`, đủ để bắt
// cả `import ... from '@storybook/...'` lẫn `import type { StorybookConfig }`.
const storybookServeProjects = (
  configFile: string,
  context: CreateNodesContext,
  pmc: ReturnType<typeof getPackageManagerCommand>,
): CreateNodesResult => {
  const content = readFileSync(join(context.workspaceRoot, configFile), 'utf8');
  if (!content.includes('@storybook/')) {
    return { projects: {} };
  }
  const configDir = dirname(configFile);
  const projectRoot = findProjectRoot(configDir, context);
  if (projectRoot === undefined) {
    return { projects: {} };
  }
  return {
    projects: {
      [projectRoot]: {
        root: projectRoot,
        targets: {
          [SERVE_TARGET_NAME]: serveTarget(
            // Config dir luôn relative với project root vừa tìm được, nên `./`
            // đứng đầu là an toàn kể cả khi root trùng config dir.
            `${pmc.exec} storybook dev --config-dir ./${relative(projectRoot, configDir)}`,
            projectRoot,
            {
              technologies: ['storybook'],
              description: 'Serve Storybook',
              help: {
                command: 'storybook dev --help',
                example: { options: { port: 6006, ci: true } },
              },
            },
          ),
        },
      },
    },
  };
};

// `nuxt.config.*` không mơ hồ (tên file chỉ Nuxt mới dùng), nên không cần đọc
// nội dung; project root là thư mục chứa config.
const nuxtServeProjects = (
  configFile: string,
  context: CreateNodesContext,
  pmc: ReturnType<typeof getPackageManagerCommand>,
): CreateNodesResult => {
  const projectRoot = dirname(configFile);
  if (!isRootProject(context.workspaceRoot, projectRoot)) {
    return { projects: {} };
  }
  return {
    projects: {
      [projectRoot]: {
        root: projectRoot,
        targets: {
          [SERVE_TARGET_NAME]: serveTarget(
            `${pmc.exec} nuxt dev`,
            projectRoot,
            {
              technologies: ['nuxt'],
              description: 'Serve Nuxt app',
              help: {
                command: 'nuxt dev --help',
                example: { options: { port: 3000 } },
              },
            },
          ),
        },
      },
    },
  };
};

// Serve là tiến trình dài: không cache, không khai báo outputs.
const serveTarget = (
  command: string,
  projectRoot: string,
  metadata: NonNullable<TargetConfiguration['metadata']>,
): TargetConfiguration => ({
  command,
  options: { cwd: projectRoot },
  continuous: true,
  cache: false,
  metadata,
});

/**
 * Tìm project root gần nhất tính từ config dir (gồm cả chính nó), đi ngược
 * lên. Rule skip-root đồng bộ với tools/plugins/nx/golang: workspace root chỉ
 * được tính khi tự nó có `project.json` (một `package.json` ở root không đủ).
 * @returns Project root tương đối với workspace root, hoặc undefined khi config
 * không thuộc project nào.
 */
const findProjectRoot = (
  configDir: string,
  context: CreateNodesContext,
): string | undefined => {
  let dir = configDir;
  while (dir !== '.') {
    if (
      existsSync(join(context.workspaceRoot, dir, 'project.json')) ||
      existsSync(join(context.workspaceRoot, dir, 'package.json'))
    ) {
      return dir;
    }
    dir = dirname(dir);
  }
  return isRootProject(context.workspaceRoot, '.') ? '.' : undefined;
};
