/**
 * Thuật toán sắp xếp các trường trong `package.json`:
 *
 * - Các trường top-level được xếp theo thứ tự canonical của npm (danh sách
 *   `fields` bên dưới); trường không có trong danh sách được nối vào cuối theo
 *   alphabet; key bắt đầu bằng `_` luôn về cuối.
 * - Một số trường được sort đệ quy theo quy tắc riêng: dependencies theo
 *   alphabet (kiểu so sánh tùy package manager), `scripts` giữ `pre`/`post`
 *   cạnh script gốc của nó, `exports` đưa điều kiện `default` xuống cuối,
 *   `keywords`/`files` chỉ dedup, v.v.
 *
 * Hàm nhận vào cả chuỗi JSON lẫn object: với chuỗi, indent, newline và dòng
 * cuối được giữ nguyên sau khi sort.
 */

import fs from 'node:fs';

type PlainObject = Record<string, unknown>;
type Comparator = (a: string, b: string) => number;
type Over = (x: unknown, ...args: unknown[]) => unknown;

const pipe =
  (fns: Over[]) =>
  (x: unknown, ...args: unknown[]): unknown =>
    fns.reduce((result, fn) => fn(result, ...args), x);

const isPlainObject = (x: unknown): x is PlainObject => {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
};

const onArray =
  (fn: (x: unknown[]) => unknown) =>
  (x: unknown): unknown =>
    Array.isArray(x) ? fn(x) : x;

const onStringArray =
  (fn: (x: string[]) => unknown) =>
  (x: unknown): unknown =>
    Array.isArray(x) && x.every((item) => typeof item === 'string') ? fn(x) : x;

const uniq = onStringArray((xs) => [...new Set(xs)]);

const sortArray = onStringArray((array) => array.toSorted());

const uniqAndSortArray = pipe([uniq, sortArray]);

const onObject =
  (fn: (x: PlainObject, ...args: unknown[]) => unknown) =>
  (x: unknown, ...args: unknown[]): unknown =>
    isPlainObject(x) ? fn(x, ...args) : x;

/**
 * Sắp xếp key của một object: các key có trong danh sách cho trước đứng trước
 * theo đúng thứ tự đó, phần còn lại nối vào cuối theo alphabet.
 * @returns Object mới với các key theo thứ tự trên, giữ nguyên giá trị.
 */
function sortObjectKeys<T extends PlainObject>(
  object: T,
  sortWith?: readonly string[] | Comparator,
): T {
  const keys = Object.keys(object);
  const sorted = keys.sort(
    typeof sortWith === 'function' ? sortWith : undefined,
  );
  const ordered =
    typeof sortWith === 'function' ? sorted : [...(sortWith ?? []), ...sorted];
  return Object.fromEntries(
    ordered
      .filter((key) => Object.hasOwn(object, key))
      .map((key) => [key, object[key]] as const),
  ) as T;
}

const sortObjectBy = (
  sortWith?: readonly string[] | Comparator,
  deep?: boolean,
): Over => {
  const over = (x: unknown): unknown => {
    if (!isPlainObject(x)) {
      return x;
    }
    let object: PlainObject = x;
    if (deep) {
      object = Object.fromEntries(
        Object.entries(object).map(([key, value]) => [key, over(value)]),
      );
    }
    return sortObjectKeys(object, sortWith);
  };
  return over;
};

const sortObject = sortObjectBy();
const sortURLObject = sortObjectBy(['type', 'url']);
const sortPeopleObject = sortObjectBy(['name', 'email', 'url']);
const sortDirectories = sortObjectBy([
  'lib',
  'bin',
  'man',
  'doc',
  'example',
  'test',
]);

const overProperty = (property: string, over: Over): Over =>
  onObject((object, ...args) =>
    Object.hasOwn(object, property)
      ? { ...object, [property]: over(object[property], ...args) }
      : object,
  );

// Danh sách git hook chuẩn theo man githooks(1), dùng làm thứ tự ưu tiên khi
// sort các trường cấu hình hook (husky, simple-git-hooks)
const gitHooks = [
  'applypatch-msg',
  'commit-msg',
  'fsmonitor-watchman',
  'p4-changelist',
  'p4-post-changelist',
  'p4-pre-submit',
  'p4-prepare-changelist',
  'post-applypatch',
  'post-checkout',
  'post-commit',
  'post-index-change',
  'post-merge',
  'post-receive',
  'post-rewrite',
  'post-update',
  'pre-applypatch',
  'pre-auto-gc',
  'pre-commit',
  'pre-merge-commit',
  'pre-push',
  'pre-rebase',
  'pre-receive',
  'prepare-commit-msg',
  'proc-receive',
  'push-to-checkout',
  'reference-transaction',
  'sendemail-validate',
  'update',
];

const sortGitHooks = sortObjectBy(gitHooks);

type Version = readonly [number, number, number];

// shortcut: so sánh semver rút gọn cho sortObjectBySemver (thứ tự của
// `pnpm.overrides`): đọc version đầu tiên xuất hiện trong range (đủ cho ^, ~,
// >=, x-range, hyphen, `||` lấy phần nhỏ nhất); range không parse được rơi về
// localeCompare trên key gốc. Nâng cấp dùng logic semver đầy đủ nếu thứ tự
// sort sai thực tế.
const parseVersion = (spec: string): Version | null => {
  const match = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(spec);
  return match
    ? [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)]
    : null;
};

const compareVersions = (a: Version, b: Version): number =>
  a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

const minRangeVersion = (range: string): Version | null => {
  const versions = range
    .split('||')
    .map((alternative) => parseVersion(alternative))
    .filter((version): version is Version => version !== null);
  return versions.toSorted(compareVersions)[0] ?? null;
};

const parseNameAndVersionRange = (
  specifier: string,
): { name: string; range?: string } => {
  // Selector lồng của pnpm (`parent@range>child`) chỉ sort theo phần parent;
  // khi phần đó thiếu range, comparator rơi về so nguyên key gốc
  const [nameAndVersion = ''] = specifier.split('>');
  const atMatches = [...nameAndVersion.matchAll(/@/g)];
  if (
    atMatches.length === 0 ||
    (atMatches.length === 1 && atMatches[0]?.index === 0)
  ) {
    return { name: specifier };
  }
  const splitIndex = atMatches.at(-1)?.index ?? 0;
  return {
    name: nameAndVersion.substring(0, splitIndex),
    range: nameAndVersion.substring(splitIndex + 1),
  };
};

const sortObjectBySemver = sortObjectBy((a, b) => {
  const { name: aName, range: aRange } = parseNameAndVersionRange(a);
  const { name: bName, range: bRange } = parseNameAndVersionRange(b);

  if (aName !== bName) {
    return aName.localeCompare(bName, 'en');
  }
  const aVersion = minRangeVersion(aRange ?? '');
  const bVersion = minRangeVersion(bRange ?? '');
  if (aVersion && bVersion) {
    return compareVersions(aVersion, bVersion);
  }
  return a.localeCompare(b, 'en');
});

const getPackageName = (ident: string): string => {
  const index = ident.indexOf('@', ident.startsWith('@') ? 1 : 0);
  // Không nên xảy ra, trừ khi người dùng tự sửa tay package.json
  return index === -1 ? ident : ident.slice(0, index);
};

const sortObjectByIdent: Comparator = (a, b) => {
  const packageNameA = getPackageName(a);
  const packageNameB = getPackageName(b);

  if (packageNameA < packageNameB) {
    return -1;
  }
  if (packageNameA > packageNameB) {
    return 1;
  }
  return 0;
};

// Cache theo `process.cwd()` thay vì một biến, để cho phép người dùng gọi
// `process.chdir()` tự do
const lockfileCache = new Map<string, boolean>();
const hasYarnOrPnpmFiles = (): boolean => {
  const cwd = process.cwd();
  if (!lockfileCache.has(cwd)) {
    lockfileCache.set(
      cwd,
      fs.existsSync('yarn.lock') ||
        fs.existsSync('.yarn/') ||
        fs.existsSync('.yarnrc.yml') ||
        fs.existsSync('pnpm-lock.yaml') ||
        fs.existsSync('pnpm-workspace.yaml'),
    );
  }
  return lockfileCache.get(cwd) ?? false;
};

/**
 * Dò package manager từ package.json và các lockfile để quyết định có sort
 * dependencies kiểu npm hay không. Mặc định coi là npm khi không dò được.
 * @returns True khi nên sort dependencies theo kiểu npm.
 */
function shouldSortDependenciesLikeNpm(packageJson: PlainObject): boolean {
  // https://github.com/nodejs/corepack
  if (typeof packageJson.packageManager === 'string') {
    return packageJson.packageManager.startsWith('npm@');
  }

  const devEngines = packageJson.devEngines;
  if (
    isPlainObject(devEngines) &&
    isPlainObject(devEngines.packageManager) &&
    typeof devEngines.packageManager.name === 'string'
  ) {
    return devEngines.packageManager.name === 'npm';
  }

  if (packageJson.pnpm) {
    return false;
  }

  // Tối ưu: check npm tường minh trước khi đọc FS
  if (isPlainObject(packageJson.engines) && packageJson.engines.npm) {
    return true;
  }

  if (hasYarnOrPnpmFiles()) {
    return false;
  }

  return true;
}

/**
 * Sort dependencies theo alphabet, dò package manager để chọn kiểu so sánh:
 * npm dùng so sánh locale-aware, yarn/pnpm dùng so sánh chuỗi thường (mô phỏng
 * CLI npm qua `@npmcli/package-json`).
 */
const sortDependencies = onObject((dependencies, packageJson) => {
  // Tránh đọc file khi không cần
  if (Object.keys(dependencies).length < 2) {
    return dependencies;
  }

  if (
    isPlainObject(packageJson) &&
    shouldSortDependenciesLikeNpm(packageJson)
  ) {
    return sortObjectKeys(dependencies, (a, b) => a.localeCompare(b, 'en'));
  }

  return sortObjectKeys(dependencies);
});

/**
 * `workspaces` có thể là array (npm/yarn classic) hoặc object (pnpm/bun). Với
 * array, không sort alphabetically vì scripts có thể cần thứ tự chạy cụ thể.
 * @see https://docs.npmjs.com/cli/v7/using-npm/workspaces?v=true#running-commands-in-the-context-of-workspaces
 */
const sortWorkspaces: Over = pipe([
  sortObjectBy(['packages', 'catalog']),
  overProperty('packages', uniqAndSortArray),
  overProperty('catalog', sortDependencies),
]);

// https://github.com/eslint/eslint/blob/acc0e47572a9390292b4e313b4a4bf360d236358/conf/config-schema.js
const eslintBaseConfigProperties = [
  // `files` và `excludedFiles` chỉ có trên `overrides[]`; đưa vào đây để sort
  // `overrides[]` được đơn giản, không phải sort hai lần
  'files',
  'excludedFiles',
  'env',
  'parser',
  'parserOptions',
  'settings',
  'plugins',
  'extends',
  'rules',
  'overrides',
  'globals',
  'processor',
  'noInlineConfig',
  'reportUnusedDisableDirectives',
];
const sortEslintConfig: Over = pipe([
  sortObjectBy(eslintBaseConfigProperties),
  overProperty('env', sortObject),
  overProperty('globals', sortObject),
  overProperty(
    'overrides',
    onArray((overrides) =>
      overrides.map((override) => sortEslintConfig(override)),
    ),
  ),
  overProperty('parserOptions', sortObject),
  overProperty(
    'rules',
    sortObjectBy(
      (rule1, rule2) =>
        rule1.split('/').length - rule2.split('/').length ||
        rule1.localeCompare(rule2),
    ),
  ),
  overProperty('settings', sortObject),
]);

const sortVSCodeBadgeObject = sortObjectBy(['description', 'url', 'href']);

const sortPrettierConfig: Over = pipe([
  onObject((config) =>
    sortObjectKeys(config, [
      ...Object.keys(config)
        .filter((key) => key !== 'overrides')
        .sort(),
      'overrides',
    ]),
  ),
  overProperty(
    'overrides',
    onArray((overrides) =>
      overrides.map((override) =>
        pipe([sortObject, overProperty('options', sortObject)])(override),
      ),
    ),
  ),
]);

const sortVolta = sortObjectBy(['node', 'npm', 'yarn']);

// https://github.com/google/wireit
const wireitScriptProperties = ['command', 'dependencies', 'files', 'output'];
const sortWireitScript: Over = pipe([
  sortObjectBy(wireitScriptProperties),
  overProperty(
    'dependencies',
    onArray((deps) =>
      deps.map((dep) => sortObjectBy(['script', 'cascade'])(dep)),
    ),
  ),
  overProperty(
    'env',
    onObject((env) =>
      sortObjectKeys(
        Object.fromEntries(
          Object.entries(env).map(([key, value]) => [
            key,
            sortObjectBy(['external', 'default'])(value),
          ]),
        ),
      ),
    ),
  ),
  overProperty(
    'service',
    pipe([sortObjectBy(['readyWhen']), overProperty('readyWhen', sortObject)]),
  ),
]);
const sortWireit = onObject((wireit) =>
  sortObjectKeys(
    Object.fromEntries(
      Object.entries(wireit).map(([name, config]) => [
        name,
        sortWireitScript(config),
      ]),
    ),
  ),
);
const sortDevEngines = overProperty(
  'packageManager',
  sortObjectBy(['name', 'version', 'onFail']),
);

const pnpmBaseConfigProperties = [
  'peerDependencyRules',
  'neverBuiltDependencies',
  'onlyBuiltDependencies',
  'onlyBuiltDependenciesFile',
  'allowedDeprecatedVersions',
  'allowNonAppliedPatches',
  'updateConfig',
  'auditConfig',
  'requiredScripts',
  'supportedArchitectures',
  'overrides',
  'patchedDependencies',
  'packageExtensions',
];

const sortPnpmConfig: Over = pipe([
  sortObjectBy(pnpmBaseConfigProperties, true),
  overProperty('overrides', sortObjectBySemver),
]);

// https://docs.npmjs.com/misc/scripts
const defaultNpmScripts = new Set([
  'install',
  'pack',
  'prepare',
  'publish',
  'restart',
  'shrinkwrap',
  'start',
  'stop',
  'test',
  'uninstall',
  'version',
]);

const hasDevDependency = (
  dependency: string,
  packageJson: PlainObject,
): boolean =>
  isPlainObject(packageJson.devDependencies) &&
  Object.hasOwn(packageJson.devDependencies, dependency);

const runSRegExp =
  /(?<=^|[\s&;<>|(])(?:run-s|npm-run-all2? .*(?:--sequential|--serial|-s))(?=$|[\s&;<>|)])/;

const isSequentialScript = (command: string): boolean =>
  command.includes('*') && runSRegExp.test(command);

const hasSequentialScript = (packageJson: PlainObject): boolean => {
  if (
    !hasDevDependency('npm-run-all', packageJson) &&
    !hasDevDependency('npm-run-all2', packageJson)
  ) {
    return false;
  }
  const scripts = ['scripts', 'betterScripts'].flatMap((field) =>
    isPlainObject(packageJson[field]) ? Object.values(packageJson[field]) : [],
  );
  return scripts.some(
    (script) => typeof script === 'string' && isSequentialScript(script),
  );
};

function sortScriptNames(keys: string[], prefix = ''): string[] {
  const groupMap = new Map<string, string[]>();
  for (const key of keys) {
    const rest = prefix ? key.slice(prefix.length + 1) : key;
    const colonIndex = rest.indexOf(':');
    const groupKey =
      colonIndex > 0
        ? key.slice(0, (prefix ? prefix.length + 1 : 0) + colonIndex)
        : key;
    const group = groupMap.get(groupKey) ?? [];
    group.push(key);
    groupMap.set(groupKey, group);
  }
  return [...groupMap.keys()].sort().flatMap((groupKey) => {
    const children = groupMap.get(groupKey) ?? [];
    if (
      children.length > 1 &&
      children.some((key) => key !== groupKey && key.startsWith(groupKey + ':'))
    ) {
      const direct = children
        .filter((key) => key === groupKey || !key.startsWith(groupKey + ':'))
        .sort();
      const nested = children.filter((key) => key.startsWith(groupKey + ':'));
      return [...direct, ...sortScriptNames(nested, groupKey)];
    }
    return children.sort();
  });
}

const sortScripts = onObject((scripts, packageJson) => {
  let names = Object.keys(scripts);
  const prefixable = new Set<string>();

  names = names.map((name) => {
    const omitted = name.replace(/^(?:pre|post)/, '');
    if (defaultNpmScripts.has(omitted) || names.includes(omitted)) {
      prefixable.add(omitted);
      return omitted;
    }
    return name;
  });

  if (!(isPlainObject(packageJson) && hasSequentialScript(packageJson))) {
    names = sortScriptNames(names);
  }
  names = names.flatMap((key) =>
    prefixable.has(key) ? [`pre${key}`, key, `post${key}`] : [key],
  );
  return sortObjectKeys(scripts, names);
});

const sortConditions = (conditions: string[]): string[] => {
  const restConditions = conditions.filter(
    (condition) => condition !== 'default',
  );
  const defaultConditions = conditions.filter(
    (condition) => condition === 'default',
  );
  return [...restConditions, ...defaultConditions];
};

const sortExports: Over = onObject((exports) => {
  const paths: string[] = [];
  const conditions: string[] = [];
  for (const key of Object.keys(exports)) {
    if (key.startsWith('.')) {
      paths.push(key);
    } else {
      conditions.push(key);
    }
  }
  return Object.fromEntries(
    [...paths, ...sortConditions(conditions)].map((key) => [
      key,
      sortExports(exports[key]),
    ]),
  );
});

// Các trường ghi chú `vscode` chỉ dành cho VS Code extension manifest
// https://code.visualstudio.com/api/references/extension-manifest
interface FieldSorter {
  readonly key: string;
  readonly over?: Over;
}

const fields: FieldSorter[] = [
  { key: '$schema' },
  { key: 'name' },
  /* vscode */ { key: 'displayName' },
  { key: 'version' },
  /* yarn */ { key: 'stableVersion' },
  { key: 'private' },
  { key: 'description' },
  /* vscode */ { key: 'categories', over: uniq },
  { key: 'keywords', over: uniq },
  { key: 'homepage' },
  { key: 'bugs', over: sortObjectBy(['url', 'email']) },
  { key: 'repository', over: sortURLObject },
  { key: 'funding', over: sortURLObject },
  { key: 'license', over: sortURLObject },
  /* vscode */ { key: 'qna' },
  { key: 'author', over: sortPeopleObject },
  {
    key: 'maintainers',
    over: onArray((maintainers) => maintainers.map(sortPeopleObject)),
  },
  {
    key: 'contributors',
    over: onArray((contributors) => contributors.map(sortPeopleObject)),
  },
  /* vscode */ { key: 'publisher' },
  { key: 'sideEffects' },
  { key: 'type' },
  { key: 'imports' },
  { key: 'exports', over: sortExports },
  { key: 'main' },
  { key: 'svelte' },
  { key: 'umd:main' },
  { key: 'jsdelivr' },
  { key: 'unpkg' },
  { key: 'module' },
  { key: 'source' },
  { key: 'jsnext:main' },
  { key: 'browser' },
  { key: 'react-native' },
  { key: 'types' },
  { key: 'typesVersions' },
  { key: 'typings' },
  { key: 'style' },
  { key: 'example' },
  { key: 'examplestyle' },
  { key: 'assets' },
  { key: 'bin', over: sortObject },
  { key: 'man' },
  { key: 'directories', over: sortDirectories },
  { key: 'files', over: uniq },
  { key: 'workspaces', over: sortWorkspaces },
  // node-pre-gyp https://www.npmjs.com/package/node-pre-gyp#1-add-new-entries-to-your-packagejson
  {
    key: 'binary',
    over: sortObjectBy([
      'module_name',
      'module_path',
      'remote_path',
      'package_name',
      'host',
    ]),
  },
  { key: 'scripts', over: sortScripts },
  { key: 'betterScripts', over: sortScripts },
  { key: 'allowScripts', over: sortDependencies },
  { key: 'wireit', over: sortWireit },
  /* vscode */ { key: 'l10n' },
  /* vscode */ { key: 'contributes', over: sortObject },
  /* vscode */ { key: 'activationEvents', over: uniq },
  { key: 'husky', over: overProperty('hooks', sortGitHooks) },
  { key: 'simple-git-hooks', over: sortGitHooks },
  { key: 'pre-commit' },
  { key: 'commitlint', over: sortObject },
  { key: 'lint-staged' },
  { key: 'nano-staged' },
  { key: 'config', over: sortObject },
  { key: 'nodemonConfig', over: sortObject },
  { key: 'browserify', over: sortObject },
  { key: 'babel', over: sortObject },
  { key: 'browserslist' },
  { key: 'xo', over: sortObject },
  { key: 'prettier', over: sortPrettierConfig },
  { key: 'eslintConfig', over: sortEslintConfig },
  { key: 'eslintIgnore' },
  { key: 'npmpkgjsonlint', over: sortObject },
  { key: 'npmPackageJsonLintConfig', over: sortObject },
  { key: 'npmpackagejsonlint', over: sortObject },
  { key: 'release', over: sortObject },
  { key: 'remarkConfig', over: sortObject },
  { key: 'stylelint' },
  { key: 'ava', over: sortObject },
  { key: 'jest', over: sortObject },
  { key: 'jest-junit', over: sortObject },
  { key: 'jest-stare', over: sortObject },
  { key: 'mocha', over: sortObject },
  { key: 'nyc', over: sortObject },
  { key: 'c8', over: sortObject },
  { key: 'tap', over: sortObject },
  { key: 'oclif', over: sortObjectBy(undefined, true) },
  { key: 'resolutions', over: sortObject },
  { key: 'overrides', over: sortDependencies },
  // Quy ước của repo: engines/packageManager/pnpm đứng trước nhóm dependencies
  { key: 'engines', over: sortObject },
  { key: 'packageManager' },
  { key: 'pnpm', over: sortPnpmConfig },
  { key: 'dependencies', over: sortDependencies },
  { key: 'devDependencies', over: sortDependencies },
  { key: 'dependenciesMeta', over: sortObjectBy(sortObjectByIdent, true) },
  { key: 'peerDependencies', over: sortDependencies },
  // peerDependenciesMeta chỉ sort key ở depth 2; giá trị meta giữ nguyên thứ tự.
  { key: 'peerDependenciesMeta', over: sortObjectBy(undefined, true) },
  { key: 'optionalDependencies', over: sortDependencies },
  { key: 'bundledDependencies', over: uniqAndSortArray },
  { key: 'bundleDependencies', over: uniqAndSortArray },
  /* vscode */ { key: 'extensionPack', over: uniqAndSortArray },
  /* vscode */ { key: 'extensionDependencies', over: uniqAndSortArray },
  { key: 'flat' },
  { key: 'engineStrict', over: sortObject },
  { key: 'devEngines', over: sortDevEngines },
  { key: 'volta', over: sortVolta },
  { key: 'languageName' },
  { key: 'os' },
  { key: 'cpu' },
  { key: 'preferGlobal', over: sortObject },
  { key: 'publishConfig', over: sortObject },
  /* vscode */ { key: 'icon' },
  /* vscode */ {
    key: 'badges',
    over: onArray((badge) => badge.map(sortVSCodeBadgeObject)),
  },
  /* vscode */ { key: 'galleryBanner', over: sortObject },
  /* vscode */ { key: 'preview' },
  /* vscode */ { key: 'markdown' },
];

const defaultSortOrder = fields.map(({ key }) => key);

const overFields: Over = pipe(
  fields
    .map(({ key, over }) => (over ? overProperty(key, over) : undefined))
    .filter((over): over is Over => over !== undefined),
);

// shortcut: detect-indent/detect-newline rút gọn: chỉ đo indent của dòng có
// nội dung đầu tiên và dò CRLF thô; đủ dùng vì prettier in lại toàn bộ file
// theo cấu hình của nó sau khi sort
const detectIndent = (json: string): string =>
  /(?:^|\n)([ \t]+)\S/.exec(json)?.[1] ?? '';

function editStringJSON(
  json: string | PlainObject,
  over: (x: PlainObject) => PlainObject,
): string | PlainObject {
  if (typeof json === 'string') {
    const indent = detectIndent(json);
    const endCharacters = json.endsWith('\n') ? '\n' : '';
    const newline = json.includes('\r\n') ? '\r\n' : '\n';
    let result =
      JSON.stringify(over(JSON.parse(json) as PlainObject), null, indent) +
      endCharacters;
    if (newline === '\r\n') {
      result = result.replaceAll('\n', newline);
    }
    return result;
  }

  return over(json);
}

export interface SortPackageJsonOptions {
  /** Thứ tự tùy chỉnh cho các trường top-level của package.json. */
  readonly sortOrder?: readonly string[] | Comparator;
}

export function sortPackageJson(
  json: string,
  options?: SortPackageJsonOptions,
): string;
export function sortPackageJson<T extends PlainObject>(
  json: T,
  options?: SortPackageJsonOptions,
): T;
export function sortPackageJson(
  jsonIsh: string | PlainObject,
  options: SortPackageJsonOptions = {},
): string | PlainObject {
  // onObject trả Over (x: unknown) => unknown; ngữ cảnh ở đây luôn truyền
  // PlainObject và nhận lại PlainObject, nên cast một lần tại biên là đủ
  const sortObject = onObject((json) => {
    const custom = options.sortOrder;
    let order: readonly string[] | Comparator = custom ?? defaultSortOrder;
    if (typeof order !== 'function') {
      const publicKeys: string[] = [];
      const privateKeys: string[] = [];
      for (const key of Object.keys(json)) {
        if (key.startsWith('_')) {
          privateKeys.push(key);
        } else {
          publicKeys.push(key);
        }
      }
      order = [
        ...order,
        ...defaultSortOrder,
        ...publicKeys.sort(),
        ...privateKeys.sort(),
      ];
    }
    return overFields(sortObjectKeys(json, order), json);
  }) as (x: PlainObject) => PlainObject;

  return editStringJSON(jsonIsh, sortObject);
}
