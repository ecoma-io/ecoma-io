import {
  joinPathFragments,
  updateJson,
  writeJson,
  type Tree,
} from '@nx/devkit';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface WriteProjectConfigsOptions {
  projectName: string;
  description: string;
  tags: string[];
  /** Giá trị `test.name` của Vitest, định danh npm-ish của project. */
  vitestName: string;
  environment: 'node' | 'happy-dom';
  /** Thêm plugin Vue + pool `vmThreads` vào Vitest và include `.vue` cho lib. */
  vue?: boolean;
  /** Thay `types: ["node"]` bằng `lib: ["es2023", "DOM", "DOM.Iterable"]`. */
  domLib?: boolean;
  /** Đường dẫn tương đối tới tsconfig.lib.json được tham chiếu thêm. */
  references?: string[];
  libInclude: string[];
  libExclude: string[];
}

export const TS_CONFIG_EXCLUDE = [
  'vite.config.ts',
  'vite.config.mts',
  'vitest.config.ts',
  'vitest.config.mts',
  'src/**/*.test.ts',
  'src/**/*.spec.ts',
  'src/**/*.test.tsx',
  'src/**/*.spec.tsx',
  'src/**/*.test.js',
  'src/**/*.spec.js',
  'src/**/*.test.jsx',
  'src/**/*.spec.jsx',
];

const SPEC_TYPES = [
  'vitest/globals',
  'vitest/importMeta',
  'vite/client',
  'node',
  'vitest',
];

const SPEC_INCLUDE = [
  'vitest.config.mts',
  'src/**/*.test.ts',
  'src/**/*.spec.ts',
  'tests/**/*.test.ts',
  'tests/**/*.spec.ts',
  'src/**/*.d.ts',
];

/**
 * Ghi trọn bộ config chuẩn của một project theo house pattern:
 * project.json, tsconfig trio và vitest.config.mts. Mọi target (test, lint,
 * typecheck) đều được các nx-plugin infer từ những file này, generator
 * không tự khai báo target.
 * @param tree - Cây file ảo của Nx.
 * @param projectRoot - Thư mục gốc của project mới, tương đối workspace root.
 * @param options - Định danh project và các biến thể config theo loại project.
 */
export function writeProjectConfigs(
  tree: Tree,
  projectRoot: string,
  options: WriteProjectConfigsOptions,
): void {
  // Số segment của projectRoot bằng số lần phải đi lên tới workspace root.
  const up = '../'.repeat(projectRoot.split('/').length);

  writeJson(tree, joinPathFragments(projectRoot, 'project.json'), {
    $schema: `${up}node_modules/nx/schemas/project-schema.json`,
    name: options.projectName,
    sourceRoot: `${projectRoot}/src`,
    tags: options.tags,
    metadata: { description: options.description },
  });

  writeJson(tree, joinPathFragments(projectRoot, 'tsconfig.json'), {
    extends: `${up}tsconfig.base.json`,
    files: [],
    include: [],
    references: [
      { path: './tsconfig.lib.json' },
      { path: './tsconfig.spec.json' },
    ],
  });

  const libCompilerOptions = {
    composite: true,
    declaration: true,
    declarationMap: true,
    rootDir: '.',
    outDir: 'dist',
    tsBuildInfoFile: 'dist/tsconfig.lib.tsbuildinfo',
    emitDeclarationOnly: true,
    forceConsistentCasingInFileNames: true,
    ...(options.domLib
      ? { lib: ['es2023', 'DOM', 'DOM.Iterable'] }
      : { types: ['node'] }),
  };
  writeJson(tree, joinPathFragments(projectRoot, 'tsconfig.lib.json'), {
    extends: `${up}tsconfig.base.json`,
    compilerOptions: libCompilerOptions,
    include: options.libInclude,
    exclude: options.libExclude,
    references: (options.references ?? []).map((path) => ({ path })),
  });

  writeJson(tree, joinPathFragments(projectRoot, 'tsconfig.spec.json'), {
    extends: `${up}tsconfig.base.json`,
    compilerOptions: {
      composite: true,
      emitDeclarationOnly: true,
      outDir: './out-tsc/vitest',
      rootDir: '.',
      declaration: true,
      types: SPEC_TYPES,
      forceConsistentCasingInFileNames: true,
    },
    include: SPEC_INCLUDE,
    references: [{ path: './tsconfig.lib.json' }],
  });

  tree.write(
    joinPathFragments(projectRoot, 'vitest.config.mts'),
    vitestConfigContent({
      cacheDir: `${up}.cache/vite/${projectRoot}`,
      fsModuleCachePath: `${up}.cache/vitest`,
      name: options.vitestName,
      environment: options.environment,
      vue: options.vue === true,
    }),
  );
}

interface VitestConfigContentOptions {
  cacheDir: string;
  fsModuleCachePath: string;
  name: string;
  environment: 'node' | 'happy-dom';
  vue: boolean;
}

function vitestConfigContent(options: VitestConfigContentOptions): string {
  const imports = options.vue
    ? `import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';`
    : `import { defineConfig } from 'vitest/config';`;
  const rootPlugins = options.vue ? '\n  plugins: [vue()],' : '';
  const poolLine = options.vue ? "\n    pool: 'vmThreads'," : '';
  return `${imports}

export default defineConfig(() => ({
  cacheDir: '${options.cacheDir}',${rootPlugins}
  root: import.meta.dirname,
  // Resolve @workspace/ui-* via tsconfig.base.json paths: unit tests of
  // primitives cross-importing sibling packages (the ui-field pattern) need
  // it spelled out because Vite 8 does not enable tsconfigPaths by default.
  resolve: { tsconfigPaths: true },
  test: {
    coverage: {
      enabled: true,
      provider: 'v8' as const,
      reportsDirectory: './coverage',
      thresholds: {
        branches: 80,
        functions: 80,
        lines: 80,
        statements: 80,
      },
    },
    environment: '${options.environment}',${poolLine}
    fsModuleCache: true,
    fsModuleCachePath: '${options.fsModuleCachePath}',
    globals: true,
    include: [
      '{src,tests,utils}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
    ],
    name: '${options.name}',
    reporters: ['default'],
    testTimeout: 120_000,
    watch: false,
  },
}));
`;
}

/**
 * Thư mục `files/` chứa template, đặt cạnh generator đang chạy. Đi qua
 * `import.meta.url` thay vì `__dirname`/`import.meta.dirname` vì generator
 * chạy trong cả native ESM (Nx) lẫn vite-node (vitest).
 * @param importMetaUrl - Truyền `import.meta.url` từ module gọi.
 * @returns Đường dẫn tuyệt đối tới thư mục template.
 */
export function filesDir(importMetaUrl: string): string {
  return joinPathFragments(dirname(fileURLToPath(importMetaUrl)), 'files');
}

/**
 * Đăng ký project mới vào `implicitDependencies` của `tools/workbenches/storybook`, vì storybook
 * thu thập stories bằng glob chứ không qua import, nên Nx không tự sinh được
 * cạnh này; thiếu nó thì `nx affected` bỏ qua browser test của component và
 * cache của storybook test không bị vô hiệu khi component đổi. Bỏ qua lặng lẽ
 * khi `tools/workbenches/storybook/project.json` không tồn tại. Idempotent: không append trùng.
 * @param tree - Cây file ảo của Nx.
 * @param projectName - Tên Nx của project mới (vd `ui-button`).
 */
export function registerStorybookDependency(
  tree: Tree,
  projectName: string,
): void {
  const configPath = 'tools/workbenches/storybook/project.json';
  if (!tree.exists(configPath)) {
    return;
  }
  updateJson<{ implicitDependencies?: string[] }>(tree, configPath, (json) => {
    const implicitDependencies = json.implicitDependencies ?? [];
    if (!implicitDependencies.includes(projectName)) {
      implicitDependencies.push(projectName);
    }
    return { ...json, implicitDependencies };
  });
}

/**
 * Đăng ký path mapping cho project mới trong tsconfig.base.json, theo đúng
 * quy ước hiện có của workspace (append cuối danh sách, đúng thứ tự thời gian).
 * @param tree - Cây file ảo của Nx.
 * @param importName - Tên import của package (vd `@workspace/ui-button`).
 * @param sourcePath - Đường dẫn entry, tương đối workspace root, có `./`.
 */
export function registerTsPath(
  tree: Tree,
  importName: string,
  sourcePath: string,
): void {
  updateJson<{ compilerOptions: { paths: Record<string, string[]> } }>(
    tree,
    'tsconfig.base.json',
    (json) => {
      json.compilerOptions.paths[importName] = [sourcePath];
      return json;
    },
  );
}
