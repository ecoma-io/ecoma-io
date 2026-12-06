// Đồng bộ các JSON Schema tham chiếu bởi `$schema` (JSON/JSONC/TOML) và
// comment `yaml-language-server: $schema=` (YAML) về `.schemas/` ở gốc repo.
//
// Mô hình lưu trữ hai tầng:
// - Cache chung của toolchain (`<cacheRoot>/schemas/`): nguồn sự thật cục bộ,
//   chia sẻ giữa mọi working tree: nội dung schema + state ETag
//   (conditional GET: 304 không phải tải lại nội dung, một lần mạng duy nhất
//   cho cả máy).
// - `.schemas/` trong từng working tree: bản sao copy từ cache cho ESLint
//   resolver đọc offline; gitignored vì sinh ra được từ cache.
//
// Lỗi mạng không xóa dữ liệu cũ (stale-while-error): nếu cache chung có bản
// cũ thì copy bản đó về, nếu `.schemas/` đã có file thì giữ nguyên; sync báo
// exit code khác 0 để CI phát hiện.

import { createHash } from 'node:crypto';
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { hasCode, run } from '@workspace/process';

import { resolveDirs, withLock } from './library.ts';
import type { ToolchainManifest } from './library.ts';

/** Kế hoạch đồng bộ: download nào cần chạy và catalog URL → file cuối cùng. */
export interface SchemaSyncPlan {
  /** Catalog: declared URL (kể cả alias biến thể) → tên file. */
  readonly catalog: Readonly<Record<string, string>>;
  /** Download cần thực hiện, đã dedupe theo URL đích. */
  readonly downloads: readonly {
    readonly file: string;
    readonly url: string;
  }[];
}

export type SchemaSyncStatus = 'downloaded' | 'unchanged' | 'stale';

export interface SchemaSyncEntry {
  readonly file: string;
  readonly status: SchemaSyncStatus;
  readonly url: string;
}

/** Validator HTTP lưu trong state.json của cache chung. */
export interface SchemaCacheState {
  readonly etag?: string;
  readonly lastModified?: string;
}

export interface SchemaSyncResult {
  readonly catalogPath: string;
  readonly entries: readonly SchemaSyncEntry[];
  /** File trong .schemas không còn tham chiếu, đã bị xóa. */
  readonly pruned: readonly string[];
  /**
   * Prune bị bỏ lần này vì có entry không đọc được nội dung nào (mạng lỗi +
   * cache trống/rỗng) nên không chắc file nào còn được $ref tới; `pruned` rỗng
   * kèm cờ `false` mới nghĩa là "đã prune, không có gì để xóa".
   */
  readonly pruneSkipped: boolean;
}

/**
 * Thay `{{version}}` trong template URL pin bằng version của tool.
 * @returns URL đã interpolate.
 */
export function interpolateVersion(template: string, version: string): string {
  return template.replaceAll('{{version}}', version);
}

/**
 * Trích các URL schema remote từ nội dung một file, khớp đúng các dạng mà
 * eslint-plugin-json-schema-validator nhận (lib findSchemaPathFrom*):
 * - JSON/JSONC/JSON5: property `$schema` (key quote tùy chọn, JSON5 unquoted).
 * - YAML: comment `# yaml-language-server: $schema=<url>` (tiền tố tùy chọn,
 *   `# $schema: url` cũng được nhận) trong header, hoặc key `$schema` root.
 * - TOML: key `$schema` root (bare hoặc quoted), giá trị quote đôi/đơn.
 * Plugin không hỗ trợ `# jetbrains:`; quét của tôi rộng hơn plugin ở chỗ
 * quét cả sau header và cả key lồng nên chỉ dư download, không bỏ sót. Chỉ nhận
 * http(s): path relative (schema nội bộ như project.json) và `none` sentinel
 * (tắt validation) không thuộc quản lý của sync.
 * @returns Mảng URL, theo thứ tự xuất hiện, có thể trùng.
 */
export function extractSchemaRefs(
  contents: string,
  fileName: string,
): string[] {
  const refs: string[] = [];

  if (/\.(json5?|jsonc)$/i.test(fileName)) {
    // Regex thay vì JSON.parse: file .jsonc cho phép comment/trailing comma.
    for (const match of contents.matchAll(
      /(?<=[{[,\s])["']?\$schema["']?\s*:\s*["']([^"']+)["']/g,
    )) {
      refs.push(match[1] ?? '');
    }
  } else if (/\.(ya?ml)$/i.test(fileName)) {
    // Dạng comment directive với regex giống hệt plugin (tiền tố tùy chọn).
    for (const match of contents.matchAll(
      /^\s*#\s*(?:yaml-language-server\s*:\s*)?\$schema\s*[:=]\s*(\S+)/gim,
    )) {
      refs.push(match[1] ?? '');
    }

    // Dạng key YAML thật (`$schema: <url>`), key quote tùy chọn.
    for (const match of contents.matchAll(
      /^\s*["']?\$schema["']?\s*:\s*["']?([^"'\s]+)/gm,
    )) {
      refs.push(match[1] ?? '');
    }
  } else if (/\.toml$/i.test(fileName)) {
    for (const match of contents.matchAll(
      /^\s*["']?\$schema["']?\s*=\s*["']([^"']+)["']/gm,
    )) {
      refs.push(match[1] ?? '');
    }
  }

  return refs.filter((ref) => /^https?:\/\//.test(ref));
}

/**
 * Tên file an toàn trong `.schemas/` suy ra từ URL: toàn bộ path segments
 * nối bằng `-` (không phải basename vì draft-04/schema và draft-07/schema
 * cùng basename `schema` sẽ ghi đè lẫn nhau), sanitize ký tự lạ, bắt buộc
 * kết thúc `.json`. Hàm thuần theo từng URL nên ổn định cho relative refs.
 * @returns Tên file dùng được.
 */
export function deriveSchemaFileName(url: string): string {
  const parsed = new URL(url),
    segments = parsed.pathname
      .split('/')
      .filter(
        (segment) => segment !== '' && segment !== '.' && segment !== '..',
      ),
    name = (
      segments.join('-').replace(/[^A-Za-z0-9._-]/g, '-') ||
      parsed.host.replace(/[^A-Za-z0-9._-]/g, '-')
    ).replace(/^\.+/, '');

  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) {
    throw new Error(
      `Cannot derive a safe schema file name from URL: ${url}; pin it in a tool's 'schemas' in toolchain.yaml`,
    );
  }

  return name.endsWith('.json') ? name : `${name}.json`;
}

/**
 * Dựng kế hoạch sync từ manifest + các URL khai báo quét được trong repo.
 * Pin gắn tool tải URL riêng (`{{version}}` interpolate) với tên file tường
 * minh, nên không vào catalog vì file repo khai báo relative path trỏ thẳng
 * `.schemas/<file>`. URL khai báo remote được nhóm theo host+path (bỏ qua
 * scheme và `#` cuối vì cùng tài nguyên): tải một lần, tên file suy ra từ
 * URL, catalog map mọi biến thể khai báo về file chung cho resolver.
 * @returns Kế hoạch download + catalog.
 */
export function buildSchemaSyncPlan(
  manifest: ToolchainManifest,
  declaredRefs: readonly string[],
): SchemaSyncPlan {
  const pinnedFiles = new Set<string>(),
    pinnedDownloads: { file: string; url: string }[] = [];

  for (const [name, tool] of Object.entries(manifest.tools)) {
    for (const schema of tool.schemas ?? []) {
      if (pinnedFiles.has(schema.file)) {
        throw new Error(
          `Duplicate schema pin for file ${schema.file} (tools.${name})`,
        );
      }

      pinnedFiles.add(schema.file);
      pinnedDownloads.push({
        file: schema.file,
        url: interpolateVersion(schema.url, tool.version),
      });
    }
  }

  const groups = new Map<string, { refs: Set<string>; url: string }>();

  for (const ref of declaredRefs) {
    const stripped = ref.replace(/#$/, ''),
      parsed = new URL(stripped),
      key = `${parsed.host}${parsed.pathname}`,
      group = groups.get(key) ?? { refs: new Set<string>(), url: stripped };

    // Biến thể https thắng URL tải: đa số server http chỉ redirect về https.
    if (stripped.startsWith('https://')) {
      group.url = stripped;
    }

    group.refs.add(ref);
    if (stripped !== ref) {
      group.refs.add(stripped);
    }

    groups.set(key, group);
  }

  // Tên file suy ra từ URL; hai host khác nhau cùng path thì thêm host vào
  // trước tên để phân biệt (trường hợp hiếm, ví dụ mirror).
  const byName = new Map<string, string[]>();

  for (const [key, group] of groups) {
    const name = deriveSchemaFileName(group.url),
      owners = byName.get(name) ?? [];

    owners.push(key);
    byName.set(name, owners);
  }

  const fileByKey = new Map<string, string>(),
    catalog: Record<string, string> = {};

  for (const [name, owners] of byName) {
    const collided = owners.length > 1;

    for (const key of owners) {
      const group = groups.get(key);
      if (group === undefined) {
        continue;
      }

      const host = new URL(group.url).host.replace(/[^A-Za-z0-9._-]/g, '-'),
        file = collided ? `${host}-${name}` : name;

      if (pinnedFiles.has(file)) {
        throw new Error(
          `Derived file name collision in .schemas/: '${file}' is both a pin and the derived name of ${group.url}; rename the pin's 'file'`,
        );
      }

      fileByKey.set(key, file);

      // Alias: mọi biến thể khai báo map về cùng file để resolver match.
      for (const ref of group.refs) {
        catalog[ref] = file;
      }

      // Plugin eslint-plugin-json-schema-validator rewrite
      // json.schemastore.org → www.schemastore.org trước khi resolve
      // (normalizeSchemaUrl), nên thêm alias URL đã rewrite để catalog khớp
      // request thực của plugin.
      for (const prefix of [
        'https://json.schemastore.org/',
        'http://json.schemastore.org/',
      ]) {
        for (const ref of group.refs) {
          if (ref.startsWith(prefix)) {
            catalog[`https://www.schemastore.org/${ref.slice(prefix.length)}`] =
              file;
          }
        }
      }
    }
  }

  const downloads = [
    ...pinnedDownloads,
    ...[...groups.entries()].map(([key, group]) => ({
      file: fileByKey.get(key) ?? deriveSchemaFileName(group.url),
      url: group.url,
    })),
  ];

  return { catalog, downloads };
}

/**
 * Quét các file khai báo `$schema` remote trong repo qua `git ls-files`
 * (chỉ file đã track để khớp phạm vi mà eslint lint).
 * @param root - Gốc repo cần quét.
 * @param env - Env của git; bỏ trống thì kế thừa — `git ls-files` đọc config của
 * repo hiện hành, scrub `GIT_*` (via `gitEnv()`) là lựa chọn opt-in của caller
 * (test cần fixture repo riêng không bị GIT_DIR của hook ghim nhầm).
 * @returns Mảng URL khai báo, dedupe, theo thứ tự ổn định.
 */
export async function discoverDeclaredSchemaUrls(
  root: string,
  env?: NodeJS.ProcessEnv,
): Promise<string[]> {
  const result = await run(
    [
      'git',
      'ls-files',
      '-z',
      '--',
      '*.json',
      '*.jsonc',
      '*.json5',
      '*.yml',
      '*.yaml',
      '*.toml',
    ],
    { cwd: root, env, maxBufferBytes: 64 * 1024 * 1024 },
  );

  if (result.spawnError !== undefined) {
    throw result.spawnError;
  }

  if (result.status !== 0) {
    // Git lỗi phải ném tiếp: im lặng trả `[]` là fail-open khiến sync báo xanh
    // với catalog thiếu schema.
    throw new Error(
      result.stderr.trim() ||
        `git ls-files exited with status ${result.status}`,
    );
  }

  const { stdout } = result;

  const urls = new Set<string>();

  for (const entry of stdout.split('\0')) {
    if (entry === '') {
      continue;
    }

    let contents: string;

    try {
      contents = await readFile(join(root, entry), 'utf8');
    } catch (error) {
      if (!hasCode(error, 'ENOENT')) {
        throw error;
      }

      // File trong git index nhưng đã xóa khỏi disk (staged deletion), bỏ qua.
      continue;
    }

    for (const url of extractSchemaRefs(contents, entry)) {
      urls.add(url);
    }
  }

  return [...urls].sort();
}

/**
 * Khóa cache cho một URL đích: hash ngắn của URL để tên file ổn định giữa các
 * lần chạy, không phụ thuộc basename (dịnh dạng URL dài, query...).
 * @returns Chuỗi hex 16 ký tự.
 */
function cacheKeyFor(url: string): string {
  return createHash('sha256').update(url).digest('hex').slice(0, 16);
}

/**
 * Ghi qua file temp cạnh đích rồi rename: crash giữa chừng không bao giờ để
 * lại file bị cắt cụt. File cụt cùng ETag còn valid là poison vĩnh viễn — sync
 * sau gửi if-none-match, nhận 304, copy byte cụt mãi mãi.
 */
async function writeFileAtomic(path: string, contents: string): Promise<void> {
  const temp = `${path}.${process.pid}.tmp`;

  await writeFile(temp, contents);
  await rename(temp, path);
}

/**
 * Đọc state.json của cache chung; file thiếu hoặc hỏng coi như không có cache.
 * @returns State validator theo cache key.
 */
async function readCacheState(
  cacheDir: string,
): Promise<Record<string, SchemaCacheState>> {
  try {
    return JSON.parse(
      await readFile(join(cacheDir, 'state.json'), 'utf8'),
    ) as Record<string, SchemaCacheState>;
  } catch {
    return {};
  }
}

/**
 * Tải một schema vào cache chung với conditional GET. 304 hoặc lỗi mạng trả
 * trạng thái giữ nguyên dữ liệu cũ; chỉ status 200 mới ghi nội dung mới.
 * @returns Trạng thái download và validator HTTP mới (null khi server không
 * trả header validator hoặc không tải được).
 */
async function fetchToCache(
  fetchFn: typeof fetch,
  url: string,
  cacheDir: string,
  validators: SchemaCacheState,
): Promise<{
  status: SchemaSyncStatus;
  newValidators: SchemaValidators | null;
}> {
  const headers: Record<string, string> = {};

  if (validators.etag !== undefined) {
    headers['if-none-match'] = validators.etag;
  } else if (validators.lastModified !== undefined) {
    headers['if-modified-since'] = validators.lastModified;
  }

  let response: Response;

  try {
    response = await fetchFn(url, {
      // Timeout 15s: sync là bước mạng chủ động, không treo CLI vô hạn.
      headers,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return { status: 'stale', newValidators: null };
  }

  if (response.status === 304) {
    return { status: 'unchanged', newValidators: null };
  }

  if (!response.ok) {
    return { status: 'stale', newValidators: null };
  }

  const key = cacheKeyFor(url),
    contentPath = join(cacheDir, `${key}.json`);

  // Nội dung ghi trước, state cập nhật sau: nếu CLI chết giữa chừng, lần sync
  // sau chỉ tải lại (state cũ), không bao giờ bỏ sót nội dung mới.
  await writeFileAtomic(contentPath, await response.text());

  return {
    status: 'downloaded',
    newValidators: {
      etag: response.headers.get('etag') ?? undefined,
      lastModified: response.headers.get('last-modified') ?? undefined,
    },
  };
}

export interface SchemaValidators {
  readonly etag?: string;
  readonly lastModified?: string;
}

/**
 * Trích các `$ref` HTTP bên ngoài của một schema (JSON), ví dụ meta-schema
 * 2020-12 của json-schema.org tham chiếu `meta/core`... bằng ref relative
 * giải theo `$id`. Ajv resolve các ref này khi compile, và plugin eslint
 * nạp chúng qua chính resolver này, nên thiếu trong catalog là crash khi lint.
 * Ref cục bộ (`#...`) và parse lỗi (nội dung không phải JSON) bỏ qua.
 * @returns Mảng URL tuyệt đối (đã bỏ `#` fragment), theo thứ tự xuất hiện.
 */
export function extractSchemaDependencies(
  contents: string,
  downloadUrl: string,
): string[] {
  let root: unknown;

  try {
    root = JSON.parse(contents) as unknown;
  } catch {
    return [];
  }

  const deps: string[] = [];

  // `$id` chỉ có phạm vi từ vựng (lexical): base truyền xuống cây con qua
  // tham số, không đột biến biến dùng chung để `$id` của node này không được
  // rò rỉ sang node anh em.
  const visit = (node: unknown, base: URL): void => {
    if (Array.isArray(node)) {
      for (const item of node) {
        visit(item, base);
      }

      return;
    }

    if (node === null || typeof node !== 'object') {
      return;
    }

    const record = node as Record<string, unknown>;

    if (typeof record.$id === 'string' && record.$id !== '') {
      try {
        base = new URL(record.$id, base);
      } catch {
        // $id không hợp lệ nên giữ base hiện tại.
      }
    }

    if (typeof record.$ref === 'string') {
      const ref = record.$ref;

      if (!ref.startsWith('#')) {
        try {
          const resolved = new URL(ref, base);

          resolved.hash = '';

          if (/^https?:/.test(resolved.protocol)) {
            deps.push(resolved.href);
          }
        } catch {
          // Ref không parse được thành URL nên bỏ qua.
        }
      }
    }

    for (const value of Object.values(record)) {
      visit(value, base);
    }
  };

  visit(root, new URL(downloadUrl));

  return [...new Set(deps)];
}

/**
 * Xóa file .json trong .schemas không còn được catalog tham chiếu (schema của
 * tool đã bỏ pin, URL đã đổi tên file). catalog.json không bao giờ bị prune.
 * @returns Danh sách tên file đã xóa.
 */
async function pruneUnreferenced(
  schemasDir: string,
  keep: ReadonlySet<string>,
): Promise<string[]> {
  let names: string[];

  try {
    names = await readdir(schemasDir);
  } catch {
    return []; // .schemas chưa tồn tại nên không có gì để prune.
  }

  const pruned: string[] = [];

  for (const name of names) {
    if (name === 'catalog.json' || !name.endsWith('.json') || keep.has(name)) {
      continue;
    }

    await rm(join(schemasDir, name), { force: true });
    pruned.push(name);
  }

  return pruned;
}

/**
 * Đồng bộ: tải schema vào cache chung (conditional GET, lock per-URL để nhiều
 * working tree sync song song an toàn), copy bản mới nhất vào `.schemas/`,
 * ghi catalog.json, prune file không còn tham chiếu.
 * @returns Kết quả sync để command in ra.
 */
export async function syncSchemas(options: {
  fetchFn?: typeof fetch;
  manifest: ToolchainManifest;
  root: string;
  /** Override thư mục cache chung (test); mặc định theo resolveDirs. */
  cacheDir?: string;
  /**
   * Env cho `git ls-files` bên trong (test truyền `gitEnv()` để fixture repo
   * không bị GIT_DIR của hook ghim vào repo thật); bỏ trống thì kế thừa.
   */
  env?: NodeJS.ProcessEnv;
}): Promise<SchemaSyncResult> {
  const fetchFn = options.fetchFn ?? fetch,
    schemasDir = resolve(options.root, '.schemas'),
    cacheDir =
      options.cacheDir ?? join(resolveDirs(options.root).cacheRoot, 'schemas'),
    declaredRefs = await discoverDeclaredSchemaUrls(options.root, options.env),
    plan = buildSchemaSyncPlan(options.manifest, declaredRefs);

  await mkdir(cacheDir, { recursive: true });
  await mkdir(schemasDir, { recursive: true });

  const state = await readCacheState(cacheDir),
    entries: SchemaSyncEntry[] = [],
    // Gom cập nhật validator rồi áp sau vòng lặp: gán trực tiếp sau mỗi await
    // bị rule require-atomic-updates cờ là race.
    validatorUpdates: Array<[string, SchemaValidators]> = [],
    outcomes: Array<{ contentAvailable: boolean; status: SchemaSyncStatus }> =
      [],
    // Hàng đợi phẳng: xử lý index-based vì dep phát hiện trong lúc tải được
    // đẩy thêm vào cuối (découplement $ref của schema đã tải, xem dưới).
    downloads = [...plan.downloads],
    catalog: Record<string, string> = { ...plan.catalog },
    fileByUrl = new Map<string, string>(),
    urlByFile = new Map<string, string>();

  for (const { url, file } of plan.downloads) {
    fileByUrl.set(url, file);
    urlByFile.set(file, url);
  }

  for (let index = 0; index < downloads.length; index++) {
    const { url, file } = downloads[index] as { file: string; url: string },
      key = cacheKeyFor(url),
      copyPath = join(schemasDir, file),
      cachedContent = join(cacheDir, `${key}.json`);

    // Lock per-URL trong cache chung: hai working tree sync cùng lúc thì một
    // người tải, người kia chờ rồi copy nên không đụng mạng lặp lại.
    const outcome = await withLock(join(cacheDir, `${key}.lock`), async () => {
      // Bản copy mutable của state entry để mutation chỉ local, không đụng state
      // chung (SchemaCacheState readonly là cho state.json lưu đĩa).
      const validators: { etag?: string; lastModified?: string } = {
          ...(state[key] ?? {}),
        },
        cached = await readFileOrNull(cachedContent);

      if (cached === null || cached.length === 0) {
        // Nội dung cache mất (xóa tay) hoặc rỗng (artifact bị cắt cụt —
        // schema thật không bao giờ rỗng) mà state còn → validator cũ sai
        // (server sẽ trả 304 cho nội dung ta không còn) nên tải lại từ đầu.
        delete validators.etag;
        delete validators.lastModified;
      }

      const result = await fetchToCache(fetchFn, url, cacheDir, validators);

      if (result.newValidators !== null) {
        validatorUpdates.push([key, result.newValidators]);
      }

      // 304 → copy nội dung đã có trong cache; lỗi mạng → copy bản stale nếu
      // cache còn; cache trống và mạng lỗi → giữ nguyên file cũ trong
      // .schemas (nếu có) để không bao giờ tự phá bản đang dùng.
      // Cache file rỗng là artifact bị cắt cụt chứ không phải schema: cấm đè
      // bản .schemas còn dùng được bằng nó.
      const fresh = await readFileOrNull(cachedContent);

      if (fresh === null || fresh.length === 0) {
        return { contentAvailable: false, status: result.status };
      }

      await writeFileAtomic(copyPath, fresh);

      // $ref HTTP bên ngoài (companion metaschema...) cũng phải nằm offline
      // trong .schemas vì plugin nạp chúng qua resolver khi compile.
      for (const dep of extractSchemaDependencies(fresh, url)) {
        if (fileByUrl.has(dep)) {
          continue;
        }

        const depFile = deriveSchemaFileName(dep),
          owner = urlByFile.get(depFile);

        if (owner !== undefined && owner !== dep) {
          throw new Error(
            `Derived file name collision in .schemas/: '${depFile}' is needed by both ${owner} and ${dep}`,
          );
        }

        fileByUrl.set(dep, depFile);
        urlByFile.set(depFile, dep);
        catalog[dep] = depFile;
        downloads.push({ file: depFile, url: dep });
      }

      return { contentAvailable: true, status: result.status };
    });

    entries.push({ file, status: outcome.status, url });
    outcomes.push(outcome);
  }

  for (const [key, validators] of validatorUpdates) {
    state[key] = validators;
  }

  await writeFileAtomic(
    join(cacheDir, 'state.json'),
    `${JSON.stringify(state, null, 2)}\n`,
  );

  // Prune chỉ bị chặn khi có entry KHÔNG đọc được nội dung nào (mạng lỗi +
  // cache trống/rỗng): khi đó keep-set thiếu dep của entry đó nên prune có thể
  // xóa file .schemas đang chạy tốt. Entry stale nhưng cache còn nội dung thì
  // dep discovery vẫn đầy đủ nên prune chạy — không để một entry stale vĩnh
  // viễn (server chết vĩnh viễn) khiến .schemas chất rác không bao giờ dọn.
  const pruneSkipped = outcomes.some(
      ({ contentAvailable }) => !contentAvailable,
    ),
    pruned = pruneSkipped
      ? []
      : await pruneUnreferenced(
          schemasDir,
          // Mọi download target phải sống sót qua prune, bao gồm pin file (không
          // có trong catalog vì file repo khai báo relative path) và $ref dep.
          new Set(downloads.map(({ file }) => file)),
        );

  const catalogPath = join(schemasDir, 'catalog.json');

  // Keys sort để diff giữa các lần chạy ổn định.
  const stableCatalog = Object.fromEntries(
    Object.entries(catalog).sort(([a], [b]) => a.localeCompare(b)),
  );

  await writeFileAtomic(
    catalogPath,
    `${JSON.stringify({ version: 1, schemas: stableCatalog }, null, 2)}\n`,
  );

  return { catalogPath, entries, pruned, pruneSkipped };
}

/**
 * Đọc file hoặc null khi không tồn tại; lỗi khác (quyền...) ném tiếp.
 * @returns Nội dung file hoặc null.
 */
async function readFileOrNull(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (!hasCode(error, 'ENOENT')) {
      throw error;
    }

    return null;
  }
}
