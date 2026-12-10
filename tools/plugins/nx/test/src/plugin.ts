import {
  calculateHashesForCreateNodes,
  combineGlobPatterns,
  getNamedInputs,
  hashObject,
  type InputDefinition,
  PluginCache,
  retryOnRequireEsmRace,
  workspaceDataDirectory,
} from '@nx/devkit/internal';
import {
  type CreateNodes,
  type CreateNodesContext,
  type CreateNodesResult,
  type CreateNodesResultArray,
  createNodesFromFiles,
  detectPackageManager,
  escapeGlob,
  getPackageManagerCommand,
  joinPathFragments,
  type TargetConfiguration,
} from '@nx/devkit';
import { getLockFileName, getRootTsConfigFileName } from '@nx/js';
import { walkTsconfigExtendsChain } from '@nx/js/internal';
import type { RawTsconfigJsonCache } from '@nx/js/internal';
import { existsSync, readdirSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';

import { isInsideExistingProject } from '@workspace/nx-plugin-shared';

import type * as vite from 'vite';
import {
  collectSetupFileInputs,
  isDeclarableWsPath,
  resolveSetupFileCandidates,
  type VitestTestOptions,
} from '../utils/setup-file-inputs';

// Fork của plugin `@nx/vitest` 24.1.0. Bỏ toàn bộ options của upstream (đổi
// tên target, atomize target CI qua `ciTargetName`, chạy từ workspace root):
// fork này chỉ giữ một hành vi là target `test` cho mỗi config Vitest, chạy
// `vitest` với cwd là project root; project nằm trong thư mục `e2e/` nhận tên
// `e2e-test` thay vì `test`. Ngoài ra plugin còn tạo target `test`
// tĩnh cho `go.mod` (`go test ./...`) và `Cargo.toml` (`cargo test`) để thống
// nhất tên target xuyên Node/Go/Rust; hai nhánh này là config object thuần.
const configGlob = combineGlobPatterns([
  '**/{vite,vitest}.config.{js,ts,mjs,mts,cjs,cts}',
  '**/go.mod',
  '**/Cargo.toml',
  // Marker của project rule OpenGrep (`.opengrep`): nhánh tĩnh bên dưới gắn
  // target `test` chạy `opengrep test`.
  '**/.opengrep/project.json',
]);
const TEST_TARGET_NAME = 'test';
const E2E_TEST_TARGET_NAME = 'e2e-test';

const isE2EProjectRoot = (projectRoot: string): boolean =>
  projectRoot === 'e2e' || projectRoot.startsWith('e2e/');

type VitestResolvedConfig = vite.ResolvedConfig & {
  test?: VitestTestOptions & {
    projects?: unknown;
    typecheck?: { enabled?: boolean };
    coverage?: { reportsDirectory?: string };
  };
};

type CachedVitestTargets = {
  targets: Record<string, TargetConfiguration>;
  setupFileCandidates: string[];
};

/**
 * Import động qua Function constructor, có type. Body là chuỗi tĩnh hoàn toàn
 * (specifier đi qua runtime argument, không được nội suy vào code) — đủ điều
 * kiện cho rule OpenGrep `ecoma.typescript.dynamic-code-execution`. Các call
 * site chỉ truyền literal specifier.
 * @returns Promise module tương ứng với specifier.
 */
const dynamicImport = <T>(specifier: string): Promise<T> =>
  // Function constructor là cách duy nhất giữ native `import()` sống sót qua
  // CJS transform của Nx daemon (transpiler viết lại `import()` thành
  // `require`); body tĩnh nên không có dữ liệu động nào được evaluate.
  (Function as unknown as (body: string) => (specifier: string) => Promise<T>)(
    // Single literal body — exception duy nhất rule OpenGrep chấp nhận là
    // `Function("...")` một tham số, nên specifier được đọc qua `arguments[0]`
    // thay vì khai báo parameter (cần 2 tham số sẽ bị rule chặn).
    'return import(arguments[0]);',
  )(specifier);

/**
 * Nạp module `vite` an toàn dưới Nx daemon (CJS).
 * @returns Module `vite` đã import.
 */
async function loadViteDynamicImport(): Promise<typeof vite> {
  // `Function` giữ CJS transform (Nx daemon) khỏi viết lại `import('vite')`
  // thành require; trong module runner của vitest thì callback import động
  // không tồn tại, nên fallback sang import trực tiếp.
  try {
    return await dynamicImport<typeof vite>('vite');
  } catch (e) {
    if (
      (e as NodeJS.ErrnoException).code ===
      'ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING'
    ) {
      return import('vite');
    }
    throw e;
  }
}

export const createNodes: CreateNodes<object> = [
  configGlob,
  async (configFilePaths, options, context) => {
    // Tách nhánh theo loại manifest TRƯỚC mọi xử lý Vite: go.mod/Cargo.toml
    // có target tĩnh, không được phép chạm resolveConfig/import vite.
    const results: CreateNodesResultArray = [];
    // Giữ (index, configFile) cùng lúc để không phải tra mảng theo index
    // (index access trả `T | undefined`, phải khẳng định non-null).
    const vitestEntries: { index: number; configFile: string }[] = [];
    configFilePaths.forEach((configFile, index) => {
      const base = basename(configFile);
      if (base === 'go.mod' || base === 'Cargo.toml') {
        results[index] = [
          configFile,
          staticTestProjects(configFile, base, context),
        ];
      } else if (
        base === 'project.json' &&
        basename(dirname(configFile)) === '.opengrep'
      ) {
        results[index] = [
          configFile,
          openGrepRulesProject(configFile, context),
        ];
      } else {
        vitestEntries.push({ index, configFile });
      }
    });
    if (vitestEntries.length === 0) {
      return results;
    }
    const vitestResults = await inferVitestTargets(
      vitestEntries.map((entry) => entry.configFile),
      options,
      context,
    );
    vitestEntries.forEach((entry, position) => {
      const vitestResult = vitestResults[position];
      if (vitestResult !== undefined) {
        results[entry.index] = vitestResult;
      }
    });
    return results;
  },
];

const inferVitestTargets = async (
  configFilePaths: readonly string[],
  options: object | undefined,
  context: CreateNodesContext,
): Promise<CreateNodesResultArray> => {
  const pmc = getPackageManagerCommand(
    detectPackageManager(context.workspaceRoot),
  );
  const optionsHash = hashObject(options ?? {});
  // Tách tiền tố khỏi `vitest-` của upstream: hash input khác upstream
  // (không normalizeOptions) nên không dùng chung cache entry được.
  const cachePath = join(
    workspaceDataDirectory,
    `vitest-fork-${optionsHash}.hash`,
  );
  const targetsCache = new PluginCache<CachedVitestTargets | null>(cachePath);
  const { roots: projectRoots, configFiles: validConfigFiles } =
    configFilePaths.reduce(
      (acc, configFile) => {
        const potentialRoot = dirname(configFile);
        if (checkIfConfigFileShouldBeProject(potentialRoot, context)) {
          acc.roots.push(potentialRoot);
          acc.configFiles.push(configFile);
        }
        return acc;
      },
      { roots: [] as string[], configFiles: [] as string[] },
    );
  const lockfile = getLockFileName(detectPackageManager(context.workspaceRoot));
  const tsconfigChainsByProjectRoot = collectTsconfigInputsByProjectRoot(
    projectRoots,
    context.workspaceRoot,
  );
  const hashes = await calculateHashesForCreateNodes(
    projectRoots,
    options ?? {},
    context,
    projectRoots.map((root) => [
      lockfile,
      ...(tsconfigChainsByProjectRoot.get(root) ?? []),
    ]),
  );
  const setupTsconfigJsonCache: RawTsconfigJsonCache = new Map();
  try {
    return await createNodesFromFiles(
      async (configFile, _options, context, idx) => {
        const projectRoot = dirname(configFile);
        // results from vitest.config.js will be different from results of vite.config.js
        // but the hash will be the same because it is based on the files under the project root.
        // Adding the config file path to the hash ensures that the final hash value is different
        // for different config files.
        const hash = (hashes[idx] ?? '') + configFile;
        let cached = targetsCache.get(hash);
        if (cached === undefined) {
          cached = await buildVitestTargets(
            configFile,
            projectRoot,
            context,
            pmc,
            tsconfigChainsByProjectRoot.get(projectRoot) ?? [],
          );
          // Cache the result even when it's null (a root orchestrator config)
          // so the config isn't re-resolved on every project-graph build.
          targetsCache.set(hash, cached);
        }
        // `buildVitestTargets` returns null for a root orchestrator config
        // that must not become a project; register no node for it.
        if (!cached) {
          return { projects: {} };
        }
        const { targets, setupFileCandidates } = cached;
        const project: NonNullable<CreateNodesResult['projects']>[string] = {
          root: projectRoot,
          // Resolved on every run: the cache key does not cover setup files
          // or their tsconfigs.
          targets: withSetupFileInputs(
            targets,
            setupFileCandidates,
            projectRoot,
            context.workspaceRoot,
            setupTsconfigJsonCache,
          ),
        };
        return {
          projects: {
            [projectRoot]: project,
          },
        };
      },
      validConfigFiles,
      options,
      context,
    );
  } finally {
    targetsCache.writeToDisk();
  }
};

// Nhánh tĩnh Go/Rust: manifest không được đọc nội dung ở graph time vì target
// chỉ là config object, filesystem chỉ cần cho rule skip-root.
const STATIC_TEST_MANIFESTS = {
  'go.mod': {
    command: 'go test ./...',
    manifestInput: '{projectRoot}/go.mod',
    workspaceInput: '{workspaceRoot}/go.work',
    technologies: ['go'],
    description: 'Run Go tests',
    helpCommand: 'go test -h',
    // Go nhận `--run` như `-run` (flag package chấp nhận cả hai dạng dash).
    helpExample: { options: { run: 'TestName' } },
  },
  'Cargo.toml': {
    command: 'cargo test',
    manifestInput: '{projectRoot}/Cargo.toml',
    workspaceInput: '{workspaceRoot}/Cargo.lock',
    technologies: ['cargo'],
    description: 'Run Cargo tests',
    helpCommand: 'cargo test --help',
    // Flags sau `--` đi thẳng vào test binary, không bị cargo chặn.
    helpExample: { args: ['--', '--nocapture'] },
  },
} as const;

// Manifest Go/Rust ở workspace root luôn bị skip vô điều kiện, bất kể root có
// được khai báo là project hay không: manifest root điển hình là cargo
// workspace ảo (chỉ `[workspace]`, không `[package]`) — gắn target vào đó sẽ
// chạy `cargo test` toàn workspace trên project root, trùng với target `test`
// của từng member. Nhánh tĩnh thuần config object nên không đọc nội dung
// manifest để phân biệt workspace ảo với package thật ở root, do đó không thể
// mở ngoại lệ qua `isRootProject`; cùng luật áp dụng cho `go.mod` ở root.
const skipStaticManifest = (
  context: CreateNodesContext,
  projectRoot: string,
): boolean =>
  projectRoot === '.' ||
  isInsideExistingProject(context.workspaceRoot, projectRoot);

const staticTestProjects = (
  configFile: string,
  manifestFile: keyof typeof STATIC_TEST_MANIFESTS,
  context: CreateNodesContext,
): CreateNodesResult => {
  const projectRoot = dirname(configFile);
  if (skipStaticManifest(context, projectRoot)) {
    return { projects: {} };
  }
  const manifest = STATIC_TEST_MANIFESTS[manifestFile];
  return {
    projects: {
      [projectRoot]: {
        root: projectRoot,
        targets: {
          [TEST_TARGET_NAME]: {
            command: manifest.command,
            options: { cwd: projectRoot },
            cache: true,
            inputs: [
              'default',
              manifest.manifestInput,
              manifest.workspaceInput,
              // externalDependencies của Nx là npm packages trong node_modules,
              // không phải binaries trên PATH, nên binary (go/cargo) toàn cục
              // không khai báo được; nâng cấp binary hiếm, chấp nhận miss cache
            ],
            // Cargo đặt artifact ở `{workspaceRoot}/target/` dùng chung toàn
            // workspace và Go chỉ trả exit code, nên không khai báo outputs.
            outputs: [],
            metadata: {
              technologies: [...manifest.technologies],
              description: manifest.description,
              help: {
                command: manifest.helpCommand,
                // as const trả về readonly array, không gán được cho
                // string[] mutable trong TargetConfiguration
                example: manifest.helpExample as {
                  options?: Record<string, unknown>;
                  args?: string[];
                },
              },
            },
          },
        },
      },
    },
  };
};

// `opengrep test` exit 0 cả khi không tìm thấy fixture nào, nên command không
// thể tin exit code: guard đọc JSON để fail khi rule lỗi, test fail, hoặc
// rule thiếu fixture. JS chỉ dùng nháy kép vì toàn bộ chuỗi được sh bọc trong
// nháy đơn (tránh quoting lồng nhau).
const OPENGREP_RULE_TEST_JS = [
  'const{spawnSync}=require("child_process")',
  'const r=spawnSync(process.argv[1],["test","--config","rules","tests","--json"],{encoding:"utf8",stdio:["ignore","pipe","inherit"]})',
  'if(r.status!==0){console.error("opengrep test exited "+r.status);process.exit(r.status===null?1:r.status)}',
  'let data',
  'try{data=JSON.parse(r.stdout)}catch{console.error("opengrep test wrote invalid JSON");process.exit(1)}',
  'const problems=[]',
  'let tested=0',
  'for(const [path,perFile] of Object.entries(data.results??{})){for(const [ruleId,check] of Object.entries(perFile.checks??{})){tested++;if(!check.passed){problems.push("rule test failed: "+ruleId+" ("+path+")")}}}',
  'for(const p of data.config_missing_tests??[]){problems.push("rule file has no test fixture: "+p)}',
  'for(const p of data.config_with_errors??[]){problems.push("rule file has errors: "+p)}',
  'if(problems.length>0){for(const p of problems){console.error(p)}process.exit(1)}',
  'console.log("OpenGrep rule tests passed ("+tested+" checks)")',
].join(';');

const openGrepRulesProject = (
  configFile: string,
  context: CreateNodesContext,
): CreateNodesResult => {
  const projectRoot = dirname(configFile);
  if (skipStaticManifest(context, projectRoot)) {
    return { projects: {} };
  }
  // Binary là workspace-local nên command mang path tương đối từ project root
  // (`.opengrep` → `../.toolchains/opengrep`).
  const bin = joinPathFragments(
    relative(join(context.workspaceRoot, projectRoot), context.workspaceRoot),
    '.toolchains/opengrep',
  );
  return {
    projects: {
      [projectRoot]: {
        root: projectRoot,
        targets: {
          [TEST_TARGET_NAME]: {
            command: `node -e '${OPENGREP_RULE_TEST_JS}' ${bin}`,
            options: { cwd: projectRoot },
            cache: true,
            inputs: [
              'default',
              // Phiên bản binary được pin ở toolchain.yaml; binary không khai
              // báo được qua externalDependencies (không phải npm package).
              '{workspaceRoot}/toolchain.yaml',
            ],
            outputs: [],
            metadata: {
              technologies: ['opengrep'],
              description: 'Run OpenGrep rule tests',
              help: {
                command: `${bin} test --help`,
                example: {},
              },
            },
          },
        },
      },
    },
  };
};

async function buildVitestTargets(
  configFilePath: string,
  projectRoot: string,
  context: CreateNodesContext,
  pmc: ReturnType<typeof getPackageManagerCommand>,
  tsconfigInputs: string[],
): Promise<CachedVitestTargets | null> {
  const absoluteConfigFilePath = joinPathFragments(
    context.workspaceRoot,
    configFilePath,
  );
  // Preloading esbuild avoids an intermittent `build$3 is not a function`
  // failure when vite loads configs from agent hosts.
  try {
    await dynamicImport('esbuild');
  } catch {
    // do nothing
  }
  // Workaround for race condition with vitest/node on Node 24+
  // When multiple vitest.config files are processed in parallel, Node can throw:
  // Error [ERR_INTERNAL_ASSERTION]: Cannot require() ES Module vitest/dist/node.js
  // because it is not yet fully loaded.
  // See: https://github.com/nrwl/nx/issues/34028
  try {
    await dynamicImport('vitest/node');
  } catch {
    // vitest/node not available or not needed, ignore
  }
  const { resolveConfig } = await loadViteDynamicImport();
  // Vite fills a missing `root` with `process.cwd()`, which at graph time is
  // the workspace root - not where the task runs. Capture what the config
  // actually authored so a relative path can be resolved the way Vitest will.
  let authoredViteRoot: string | undefined;
  const viteBuildConfig = (await retryOnRequireEsmRace(() =>
    resolveConfig(
      {
        configFile: absoluteConfigFilePath,
        mode: 'development',
        plugins: [
          {
            name: 'nx-capture-authored-vitest-root',
            enforce: 'post',
            config: {
              order: 'post',
              handler(config) {
                authoredViteRoot = config.root;
              },
            },
          },
        ],
      },
      'build',
    ),
  )) as VitestResolvedConfig;
  // A root config that aggregates project configs via `test.projects` is just an
  // orchestrator; the actual tests live in the individual project configs. Skip it
  // entirely so it does not register a project rooted at the workspace root (which
  // would, for example, make `nx format` treat the whole workspace as one project).
  const isWorkspaceRoot = projectRoot === '.';
  const hasProjectsProperty = Array.isArray(viteBuildConfig.test?.projects);
  if (isWorkspaceRoot && hasProjectsProperty) {
    return null;
  }
  const { testOutputs, hasTest } = getOutputs(
    viteBuildConfig,
    projectRoot,
    context.workspaceRoot,
  );
  const namedInputs = getNamedInputs(projectRoot, context);
  const targets: Record<string, TargetConfiguration> = {};
  let setupFileCandidates: string[] = [];
  if (configFilePath.includes('vitest.config') || hasTest) {
    const isTypecheckEnabled = !!viteBuildConfig.test?.typecheck?.enabled;
    setupFileCandidates = resolveSetupFileCandidates(
      viteBuildConfig,
      projectRoot,
      context.workspaceRoot,
      projectRoot,
      // Fork này không truyền `--root`, nên root trong config luôn được dùng.
      authoredViteRoot,
    );
    targets[
      isE2EProjectRoot(projectRoot) ? E2E_TEST_TARGET_NAME : TEST_TARGET_NAME
    ] = testTarget(
      namedInputs,
      testOutputs,
      projectRoot,
      pmc,
      isTypecheckEnabled,
      tsconfigInputs,
    );
  }
  return { targets, setupFileCandidates };
}

function withSetupFileInputs(
  targets: Record<string, TargetConfiguration>,
  setupFileCandidates: string[],
  projectRoot: string,
  workspaceRoot: string,
  jsonCache: RawTsconfigJsonCache,
): Record<string, TargetConfiguration> {
  if (setupFileCandidates.length === 0) return targets;
  const { files, tsconfigs } = collectSetupFileInputs(
    setupFileCandidates,
    projectRoot,
    workspaceRoot,
    jsonCache,
  );
  if (files.length === 0 && tsconfigs.length === 0) return targets;
  const setupInputs = [
    ...tsconfigs.map((f) => ({
      json: `{workspaceRoot}/${escapeGlob(f)}`,
      fields: ['compilerOptions'],
    })),
    // Whole-file, not just `compilerOptions`: these are sources Vitest
    // executes, so any change to them changes the run.
    ...files.map((f) => `{workspaceRoot}/${escapeGlob(f)}`),
  ];
  return Object.fromEntries(
    Object.entries(targets).map(([name, target]) => [
      name,
      { ...target, inputs: [...(target.inputs ?? []), ...setupInputs] },
    ]),
  );
}

function testTarget(
  namedInputs: Record<string, (string | InputDefinition)[]>,
  outputs: string[],
  cwd: string,
  pmc: ReturnType<typeof getPackageManagerCommand>,
  isTypecheckEnabled: boolean,
  tsconfigInputs: string[],
): TargetConfiguration {
  const depOutputsGlob = isTypecheckEnabled ? '**/*.{js,d.ts}' : '**/*.js';
  return {
    command: 'vitest run',
    options: { cwd },
    cache: true,
    inputs: [
      // Vitest runs on Vite, which transforms a dependency's sources and
      // resolves their TypeScript project references. When a dependency's root
      // tsconfig references its tsconfig.spec.json / tsconfig.storybook.json,
      // those files are read during resolution, yet the `production` named
      // input excludes them (so `^production` does not cover them). When
      // `production` is in use, declare them explicitly so the dependency's
      // spec/storybook tsconfigs are tracked as inputs.
      ...('production' in namedInputs
        ? [
            'default',
            '^production',
            {
              fileset: '{projectRoot}/tsconfig.spec.json',
              dependencies: true,
            },
            {
              fileset: '{projectRoot}/tsconfig.storybook.json',
              dependencies: true,
            },
          ]
        : ['default', '^default']),
      ...tsconfigInputs.map((f) => ({
        json: `{workspaceRoot}/${escapeGlob(f)}`,
        fields: ['compilerOptions'],
      })),
      {
        externalDependencies: ['vitest'],
      },
      { env: 'CI' },
      { dependentTasksOutputFiles: depOutputsGlob, transitive: true },
    ],
    outputs,
    metadata: {
      technologies: ['vitest'],
      description: 'Run Vitest tests',
      help: {
        command: `${pmc.exec} vitest --help`,
        example: {
          options: {
            bail: 1,
            coverage: true,
          },
        },
      },
    },
  };
}

function getOutputs(
  viteBuildConfig: VitestResolvedConfig,
  projectRoot: string,
  workspaceRoot: string,
) {
  const { test } = viteBuildConfig;
  const reportsDirectoryPath = normalizeOutputPath(
    test?.coverage?.reportsDirectory,
    projectRoot,
    workspaceRoot,
    'coverage',
  );
  return {
    testOutputs: [reportsDirectoryPath],
    hasTest: !!test,
  };
}

function normalizeOutputPath(
  outputPath: string | undefined,
  projectRoot: string,
  workspaceRoot: string,
  path: string,
) {
  if (!outputPath) {
    if (projectRoot === '.') {
      return `{projectRoot}/${path}`;
    } else {
      return `{workspaceRoot}/${path}/{projectRoot}`;
    }
  } else {
    if (isAbsolute(outputPath)) {
      return `{workspaceRoot}/${joinPathFragments(
        relative(workspaceRoot, outputPath),
      )}`;
    } else {
      if (outputPath.startsWith('..')) {
        return joinPathFragments('{workspaceRoot}', projectRoot, outputPath);
      } else {
        return joinPathFragments('{projectRoot}', outputPath);
      }
    }
  }
}

/**
 * Thu thập các file tsconfig mà config bundler dựa trên esbuild của Vite đọc
 * nhưng nằm ngoài project root (nên không được `default` phủ).
 *
 * `Vite < 8` dùng Build API của esbuild để bundle file config. esbuild đi
 * NGƯỢC lên từ entry point, đọc và parse mọi `tsconfig.json` trong các thư
 * mục tổ tiên cùng chuỗi `extends` của chúng. `Vite >= 8` dùng rolldown với
 * `tsconfig: false`, nhưng pnpm có thể resolve phiên bản Vite khác nhau theo
 * từng project, nên luôn thu thập: bước đi này rẻ (đọc JSON có cache) và
 * khai báo thừa input cho project Vite 8 là vô hại.
 *
 * Các file đã được xử lý ở nơi khác bị loại:
 * - Trong project root → được `default` phủ (`{projectRoot}/**\/*`)
 * - Root tsconfig (tsconfig.base.json hoặc tsconfig.json) → được native
 *   TsConfiguration hash instruction xử lý
 * - Trong node_modules → lockfile invalidate thay
 * - Ngoài workspace → không diễn đạt được thành inputs
 * @returns Map từ project root sang danh sách tsconfig ngoài root.
 */
function collectTsconfigInputsByProjectRoot(
  projectRoots: string[],
  workspaceRoot: string,
): Map<string, string[]> {
  const jsonCache: RawTsconfigJsonCache = new Map();
  const result = new Map<string, string[]>();
  const rootTsConfigName = getRootTsConfigFileName();
  // A directory cache requires project-specific filtering on replay.
  const dirChainCache = new Map<string, string[]>();
  const collectDirChain = (dir: string) => {
    const cached = dirChainCache.get(dir);
    if (cached !== undefined) return cached;
    const paths: string[] = [];
    const localSeen = new Set<string>();
    const tsconfigPath = dir
      ? join(workspaceRoot, dir, 'tsconfig.json')
      : join(workspaceRoot, 'tsconfig.json');
    if (existsSync(tsconfigPath)) {
      walkTsconfigExtendsChain(
        tsconfigPath,
        (absPath) => {
          const wsRelative = relative(workspaceRoot, absPath)
            .split(sep)
            .join('/');
          if (!localSeen.has(wsRelative)) {
            localSeen.add(wsRelative);
            paths.push(wsRelative);
          }
          return 'continue';
        },
        { jsonCache },
      );
    }
    dirChainCache.set(dir, paths);
    return paths;
  };
  for (const projectRoot of projectRoots) {
    if (projectRoot === '.') continue;
    const outside: string[] = [];
    const seen = new Set<string>();
    const collectWsRelative = (wsRelative: string) => {
      if (seen.has(wsRelative)) return;
      seen.add(wsRelative);
      if (wsRelative === rootTsConfigName) return;
      if (isDeclarableWsPath(wsRelative, projectRoot)) {
        outside.push(wsRelative);
      }
    };
    const projectTsconfig = join(workspaceRoot, projectRoot, 'tsconfig.json');
    if (existsSync(projectTsconfig)) {
      walkTsconfigExtendsChain(
        projectTsconfig,
        (absPath) => {
          collectWsRelative(
            relative(workspaceRoot, absPath).split(sep).join('/'),
          );
          return 'continue';
        },
        { jsonCache },
      );
    }
    // 2. Walk UP ancestor directories (esbuild reads every tsconfig.json
    //    between the entry point and the filesystem root)
    let dir = dirname(projectRoot);
    while (dir && dir !== '.') {
      for (const wsRelative of collectDirChain(dir)) {
        collectWsRelative(wsRelative);
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    // 3. Check the workspace root itself (dirname loop above stops at '.')
    for (const wsRelative of collectDirChain('')) {
      collectWsRelative(wsRelative);
    }
    if (outside.length > 0) {
      result.set(projectRoot, outside);
    }
  }
  return result;
}

function checkIfConfigFileShouldBeProject(
  projectRoot: string,
  context: CreateNodesContext,
): boolean {
  const siblingFiles = readdirSync(join(context.workspaceRoot, projectRoot));
  if (
    !siblingFiles.includes('package.json') &&
    !siblingFiles.includes('project.json')
  ) {
    return false;
  }
  return true;
}
