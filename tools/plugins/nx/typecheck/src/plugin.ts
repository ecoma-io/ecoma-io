import { combineGlobPatterns } from '@nx/devkit/internal';
import {
  type CreateNodes,
  type CreateNodesContext,
  type CreateNodesResult,
  createNodesFromFiles,
  type TargetConfiguration,
} from '@nx/devkit';
import { existsSync, readdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import {
  isInsideExistingProject,
  isRootProject,
} from '@workspace/nx-plugin-shared';

// Target `typecheck` thống nhất cho Rust (`cargo check`), Nuxt
// (`nuxt typecheck`) và TS (batch executor `tsc -b` của chính plugin này).
// Project chứa SFC `.vue` (Vue không phải Nuxt) thì dùng `vue-tsc -b` vì
// `tsc` thuần chỉ thấy shim `*.vue`, không check phần script của SFC. Go
// không có nhánh vì Go là compiled language, phần typecheck nằm trong
// `go build`/`golangci-lint` của targets khác. Nhánh TS từng do plugin
// built-in `@nx/js/typescript` đảm nhận; plugin này đã tiếp quản và plugin
// đó bị bỏ đăng ký khỏi nx.json. Nếu đăng ký lại `@nx/js/typescript`, hai
// plugin sẽ cùng emit target `typecheck` cho các project TS.
//
// Targets là config object thuần, không đọc nội dung manifest ở graph time
// nên không cần PluginCache.
const TYPECHECK_TARGET_NAME = 'typecheck';
const CARGO_GLOB = '**/Cargo.toml';
// Chỉ đăng ký để Nx re-infer khi file `.vue` thêm/bỏ trong project (nếu không
// target sẽ dính stale vẫn dùng `tsc`); bản thân file `.vue` không emit gì.
const VUE_GLOB = '**/*.vue';
// Một nguồn duy nhất cho bốn extension: glob đăng ký, inputs của target nuxt
// và danh sách existsSync của nhánh TS phải cùng nhận thức, nếu không thêm
// extension mới sẽ sinh hai target typecheck cho cùng một project.
const NUXT_CONFIG_EXTENSIONS = ['ts', 'js', 'mjs', 'mts'] as const;
const NUXT_CONFIG_GLOB = `**/nuxt.config.{${NUXT_CONFIG_EXTENSIONS.join(',')}}`;
const tsGlobs = [
  '**/tsconfig.json',
  '**/tsconfig.app.json',
  '**/tsconfig.lib.json',
];

// Executor sở hữu target typecheck của TS; khai báo batchImplementation +
// preferBatch trong executors.json nên Nx gộp mọi task typecheck TS vào một
// process `tsc -b` duy nhất.
export const TS_TYPECHECK_EXECUTOR = '@workspace/nx-plugin-typecheck:tsc';

// shortcut: outputs hardcode `dist` (outDir của tsconfig lib) và `out-tsc`
// (outDir của tsconfig spec) theo convention Nx; đọc outDir từ tsconfig khi
// có project lệch convention.
export const typecheckOutputs = ['{projectRoot}/dist', '{projectRoot}/out-tsc'];

const VUE_SCAN_IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'out-tsc',
  'coverage',
]);

const hasVueSfc = (workspaceRoot: string, projectRoot: string): boolean => {
  const stack = [join(workspaceRoot, projectRoot)];
  for (let dir = stack.pop(); dir !== undefined; dir = stack.pop()) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!VUE_SCAN_IGNORED_DIRS.has(entry.name)) {
          stack.push(join(dir, entry.name));
        }
      } else if (entry.name.endsWith('.vue')) {
        return true;
      }
    }
  }
  return false;
};

type StaticBranch = {
  targets: Record<string, TargetConfiguration>;
};

const buildCargoTypecheckTarget = (
  projectRoot: string,
): TargetConfiguration => ({
  command: 'cargo check',
  options: { cwd: projectRoot },
  cache: true,
  inputs: [
    'default',
    '{projectRoot}/Cargo.toml',
    // Cargo.lock nằm ở workspace root (manifest workspace), không per-crate
    '{workspaceRoot}/Cargo.lock',
  ],
  // Cargo đặt artifact ở `{workspaceRoot}/target/` dùng chung toàn workspace,
  // không khai báo outputs (cache theo exit code; incremental cache của cargo
  // làm rerun nhanh).
  outputs: [],
  metadata: {
    technologies: ['cargo', 'rust'],
    description: 'Run cargo check on project',
    help: {
      command: 'cargo check --help',
      example: { options: { 'message-format': 'short' } },
    },
  },
});

const buildNuxtTargets = (
  projectRoot: string,
): Record<string, TargetConfiguration> => ({
  // `.nuxt/` (generated, gitignored) là input thực sự của `nuxt typecheck`
  // (vue-tsc đọc `.nuxt/tsconfig.json`) nhưng không đưa vào inputs được vì
  // Nx bắc input từ file map của git. Workspace tự chạy `nuxt prepare` khi
  // `pnpm install`, nên plugin chỉ emit `typecheck`, không dependsOn gì;
  // thiếu `.nuxt` (chưa install) được chấp nhận theo owner.
  typecheck: {
    command: 'nuxt typecheck',
    options: { cwd: projectRoot },
    cache: true,
    inputs: [
      'default',
      `{projectRoot}/nuxt.config.{${NUXT_CONFIG_EXTENSIONS.join(',')}}`,
    ],
    outputs: [],
    metadata: {
      technologies: ['nuxt', 'vue-tsc'],
      description: 'Run nuxt typecheck (vue-tsc) on project',
      help: {
        command: 'nuxt typecheck --help',
        example: {},
      },
    },
  },
});

const buildTsTypecheckTarget = (
  projectRoot: string,
  tsConfig: string,
): TargetConfiguration => ({
  executor: TS_TYPECHECK_EXECUTOR,
  cache: true,
  options: { cwd: projectRoot, tsConfig },
  inputs: ['default', '^default', { externalDependencies: ['typescript'] }],
  outputs: typecheckOutputs,
  metadata: {
    technologies: ['typescript'],
    description: 'Type-check the project with tsc -b',
    help: {
      command: 'tsc -b --help',
      example: {},
    },
  },
});

// shortcut: nhánh Vue chạy `nx:run-commands` thay vì batch executor vì
// vue-tsc (3.x) chỉ export CLI `run`, chưa có API solution builder để gộp
// batch như nhánh TS; nâng cấp khi vue-tsc có host API.
const buildVueTypecheckTarget = (
  projectRoot: string,
  tsConfig: string,
): TargetConfiguration => ({
  command: `vue-tsc -b ${tsConfig}`,
  options: { cwd: projectRoot },
  cache: true,
  inputs: [
    'default',
    '^default',
    { externalDependencies: ['typescript', 'vue-tsc'] },
  ],
  outputs: typecheckOutputs,
  metadata: {
    technologies: ['typescript', 'vue-tsc'],
    description: "Type-check the project's SFCs and TS with vue-tsc -b",
    help: {
      command: 'vue-tsc --help',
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

// Nhánh TS: chọn đúng một tsconfig giữa các sibling rồi emit target, mỗi
// project một target dù nhiều file glob khớp. Ưu tiên solution `tsconfig.json`
// (references lib + spec) để `tsc -b` typecheck cả test files; project chỉ có
// app/lib config (không solution) thì dùng chính config đó. Project chứa SFC
// `.vue` nhận biến thể `vue-tsc`; project Nuxt bỏ qua vì nhánh nuxt đã sở hữu
// typecheck của nó.
const buildTsBranch = (
  configFile: string,
  context: CreateNodesContext,
): CreateNodesResult => {
  const projectRoot = dirname(configFile);
  if (
    !isRootProject(context.workspaceRoot, projectRoot) ||
    isInsideExistingProject(context.workspaceRoot, projectRoot)
  ) {
    return { projects: {} };
  }
  const hasNuxtConfig = NUXT_CONFIG_EXTENSIONS.some((ext) =>
    existsSync(join(context.workspaceRoot, projectRoot, `nuxt.config.${ext}`)),
  );
  if (hasNuxtConfig) {
    return { projects: {} };
  }
  const hasSibling = (manifest: string) =>
    existsSync(join(context.workspaceRoot, projectRoot, manifest));
  const manifest = basename(configFile);
  const isSelected =
    manifest === 'tsconfig.json' ||
    (manifest === 'tsconfig.app.json' && !hasSibling('tsconfig.json')) ||
    (manifest === 'tsconfig.lib.json' &&
      !hasSibling('tsconfig.json') &&
      !hasSibling('tsconfig.app.json'));
  if (!isSelected) {
    return { projects: {} };
  }
  // Root project là trường hợp đặc biệt: tsconfig của nó chỉ liệt kê config
  // file workspace, còn scan `.vue` với projectRoot `.` sẽ phủ cả workspace
  // và luôn dính SFC của project con (tự có typecheck riêng) → luôn nhánh tsc.
  const targets =
    projectRoot === '.'
      ? buildTsTypecheckTarget(projectRoot, manifest)
      : hasVueSfc(context.workspaceRoot, projectRoot)
        ? buildVueTypecheckTarget(projectRoot, manifest)
        : buildTsTypecheckTarget(projectRoot, manifest);
  return {
    projects: {
      [projectRoot]: {
        root: projectRoot,
        targets: {
          [TYPECHECK_TARGET_NAME]: targets,
        },
      },
    },
  };
};

export const createNodes: CreateNodes = [
  combineGlobPatterns([CARGO_GLOB, NUXT_CONFIG_GLOB, VUE_GLOB, ...tsGlobs]),
  async (configFilePaths, options, context) => {
    return await createNodesFromFiles(
      (configFile) => {
        const manifest = basename(configFile);
        if (manifest === 'Cargo.toml') {
          return staticBranch(configFile, context, (projectRoot) => ({
            [TYPECHECK_TARGET_NAME]: buildCargoTypecheckTarget(projectRoot),
          }));
        }
        // glob đã giới hạn extension, chỉ cần khớp prefix `nuxt.config.`
        if (manifest.startsWith('nuxt.config.')) {
          return staticBranch(configFile, context, buildNuxtTargets);
        }
        // File `.vue` chỉ là tín hiệu re-infer; target do nhánh tsconfig emit.
        if (manifest.endsWith('.vue')) {
          return { projects: {} };
        }
        if (
          manifest === 'tsconfig.json' ||
          manifest === 'tsconfig.app.json' ||
          manifest === 'tsconfig.lib.json'
        ) {
          return buildTsBranch(configFile, context);
        }
        return { projects: {} };
      },
      configFilePaths,
      options,
      context,
    );
  },
];
