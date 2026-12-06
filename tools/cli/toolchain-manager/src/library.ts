import { createHash } from 'node:crypto';
import {
  chmod,
  mkdir,
  open,
  readFile,
  readlink,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { homedir, platform, arch } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';

import { errorMessage, hasCode, lstatOrNull, run } from '@workspace/process';
import { Ajv, type ErrorObject } from 'ajv';
import { parse } from 'yaml';

/**
 * Toolchain Manager: cài và kiểm tra các toolchain binary ngoài được pin trong
 * `toolchain.yaml` ở gốc repository.
 *
 * Manifest là nguồn sự thật duy nhất cho phiên bản; engine cài đặt không biết
 * tên tool nào cả, nên thêm tool mới chỉ cần thêm entry trong manifest.
 *
 * Ranh giới tin cậy: SHA-256 pin trong manifest là ranh giới duy nhất. Nội dung
 * tải về được so checksum trước khi bất kỳ byte nào được thực thi hoặc cài vào
 * cache. Cơ chế này KHÔNG chống lại một tiến trình ác ý có quyền ghi cả binary
 * lẫn metadata trong cache, vì scope chỉ là bảo vệ artifact hỏng/thay thế giữa
 * đường truyền và cache state inconsistency.
 */

/** `raw` là binary trần; `tar.gz` là archive chứa binary theo `executable`. */
export type ArchiveFormat = 'raw' | 'tar.gz';

export interface ToolAsset {
  readonly archive: ArchiveFormat;
  /** Đường dẫn binary bên trong archive (bắt buộc với `tar.gz`). */
  readonly executable?: string;
  readonly sha256: string;
  readonly url: string;
}

/**
 * Pin một JSON Schema: sync-schemas tải `url` (template `{{version}}` chỉ có
 * nghĩa trong pin gắn tool) và lưu vào `.schemas/` với tên `file`. Các file
 * dùng schema này khai báo relative path trỏ vào `.schemas/<file>`, không
 * khai báo URL remote vì pin là nơi duy nhất quyết định URL tải về.
 */
export interface ToolSchema {
  readonly file: string;
  readonly url: string;
}

export interface ManifestTool {
  /** Bắt buộc với `kind: 'binary'` (mặc định); cấm khi `kind: 'venv'`. */
  readonly assets?: Readonly<Record<string, ToolAsset>>;
  /**
   * `binary` (mặc định): GitHub release binary, checksum là ranh giới tin cậy.
   * `venv`: app Python trên PyPI, cài vào venv bằng `python3 -m venv` + pip;
   * pip tự resolve cả cây dependency từ PyPI nên KHÔNG có checksum artifact —
   * ranh giới tin cậy yếu hơn `binary`, chỉ còn pin `package==version`.
   */
  readonly kind?: 'binary' | 'venv';
  /** Tên package PyPI; bắt buộc và chỉ có nghĩa khi `kind: 'venv'`. */
  readonly package?: string;
  readonly repository: string;
  /** Schemas pin theo phiên bản tool; thiếu = tool không quản lý schema nào. */
  readonly schemas?: readonly ToolSchema[];
  readonly version: string;
  /**
   * Args để lấy phiên bản của binary (mặc định `--version`); output được khớp
   * chứa `version` trước khi cache hit được công nhận.
   */
  readonly version_args?: readonly string[];
}

export interface ToolchainManifest {
  readonly schema_version: number;
  readonly tools: Readonly<Record<string, ManifestTool>>;
}

/** Metadata lưu cạnh binary trong cache để cache hit phải verify được. */
export interface InstallMetadata {
  readonly artifactSha256: string;
  readonly binarySha256: string;
  readonly version: string;
}

export interface ToolDirs {
  readonly binDir: string;
  readonly cacheRoot: string;
}

export type InstallResult = 'cached' | 'downloaded';

export interface ToolStatus {
  readonly installed: boolean;
  readonly name: string;
  /** Lý do tool chưa ổn (không cài, version lệch, binary hỏng); null khi ok. */
  readonly problem: string | null;
  readonly version: string;
}

/** JSON Schema cho `toolchain.yaml`: strict, `required` đầy đủ ở tầng asset. */
const MANIFEST_SCHEMA = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  additionalProperties: false,
  properties: {
    schema_version: { const: 1, type: 'integer' },
    tools: {
      additionalProperties: false,
      minProperties: 1,
      patternProperties: {
        '^[a-z][a-z0-9._-]*$': {
          additionalProperties: false,
          properties: {
            kind: { enum: ['binary', 'venv'] },
            package: { minLength: 1, type: 'string' },
            assets: {
              minProperties: 1,
              patternProperties: {
                '^(linux|darwin|windows)/(x64|arm64|x86)$': {
                  additionalProperties: false,
                  properties: {
                    archive: { enum: ['raw', 'tar.gz'] },
                    executable: { minLength: 1, type: 'string' },
                    sha256: { pattern: '^[0-9a-f]{64}$', type: 'string' },
                    url: { minLength: 1, type: 'string' },
                  },
                  required: ['archive', 'sha256', 'url'],
                  type: 'object',
                },
              },
              propertyNames: {
                pattern: '^(linux|darwin|windows)/(x64|arm64|x86)$',
              },
              type: 'object',
            },
            repository: { minLength: 1, type: 'string' },
            schemas: {
              items: {
                additionalProperties: false,
                properties: {
                  file: {
                    pattern: '^[A-Za-z0-9][A-Za-z0-9._-]*\\.json$',
                    type: 'string',
                  },
                  url: { minLength: 1, type: 'string' },
                },
                required: ['file', 'url'],
                type: 'object',
              },
              minItems: 1,
              type: 'array',
            },
            version: { minLength: 1, type: 'string' },
            version_args: {
              items: { type: 'string' },
              minItems: 1,
              type: 'array',
            },
          },
          required: ['repository', 'version'],
          type: 'object',
        },
      },
      type: 'object',
    },
  },
  required: ['schema_version', 'tools'],
  type: 'object',
} as const;

function formatAjvErrors(errors: ErrorObject[]): string {
  return errors
    .map((e) => `${e.instancePath} ${e.message ?? ''}`.trim())
    .join('; ');
}

/**
 * Ràng buộc semantics của một pin schema mà JSON Schema thuần khó diễn đạt:
 * `url` phải là http(s), `file` không chứa `..`. Ném lỗi với label vị trí
 * trong manifest khi vi phạm.
 */
function assertSafeSchemaPin(label: string, schema: ToolSchema): void {
  if (!/^https?:\/\//.test(schema.url)) {
    throw new Error(
      `Invalid toolchain manifest: ${label}.url must be an http(s) URL`,
    );
  }

  if (schema.file.includes('..')) {
    throw new Error(
      `Invalid toolchain manifest: ${label}.file must not contain '..'`,
    );
  }
}

/**
 * Validate manifest bằng Ajv (dependency có sẵn ở root), rồi chạy thêm các ràng
 * buộc mà schema thuần khó diễn đạt (http(s) URL, `executable` bắt buộc cho
 * `tar.gz`).
 * @returns Manifest đã validate.
 */
export function validateManifestSchema(data: unknown): ToolchainManifest {
  const validate = new Ajv({ allErrors: true }).compile(MANIFEST_SCHEMA);

  if (!validate(data)) {
    throw new Error(
      `Invalid toolchain manifest: ${formatAjvErrors(validate.errors ?? [])}`,
    );
  }

  const manifest = data as ToolchainManifest;

  for (const [name, tool] of Object.entries(manifest.tools)) {
    if (!/^https?:\/\//.test(tool.repository)) {
      throw new Error(
        `Invalid toolchain manifest: tools.${name}.repository must be an http(s) URL`,
      );
    }

    if (tool.kind === 'venv') {
      if (tool.package === undefined) {
        throw new Error(
          `Invalid toolchain manifest: tools.${name}: kind 'venv' requires 'package'`,
        );
      }

      if (tool.assets !== undefined) {
        throw new Error(
          `Invalid toolchain manifest: tools.${name}: kind 'venv' takes no 'assets'`,
        );
      }
    } else if (tool.assets === undefined) {
      throw new Error(
        `Invalid toolchain manifest: tools.${name}: missing 'assets'`,
      );
    }

    for (const [key, asset] of Object.entries(tool.assets ?? {})) {
      if (!/^https?:\/\//.test(asset.url)) {
        throw new Error(
          `Invalid toolchain manifest: tools.${name}.assets.${key}.url must be an http(s) URL`,
        );
      }

      if (asset.archive === 'tar.gz' && asset.executable === undefined) {
        throw new Error(
          `Invalid toolchain manifest: tools.${name}.assets.${key}: tar.gz asset requires 'executable' path inside archive`,
        );
      }
    }

    for (const [index, schema] of (tool.schemas ?? []).entries()) {
      assertSafeSchemaPin(`tools.${name}.schemas.${index}`, schema);
    }
  }

  return manifest;
}

export function parseManifest(contents: string): ToolchainManifest {
  let data: unknown;

  try {
    data = parse(contents);
  } catch (error) {
    throw new Error(
      `Invalid toolchain manifest: YAML parse failed: ${errorMessage(error)}`,
      { cause: error },
    );
  }

  return validateManifestSchema(data);
}

/**
 * Chọn asset cho host hiện tại; host không được hỗ trợ là lỗi ồn ào, không
 * fallback.
 * @returns Asset khớp `platform/arch`; thiếu cặp thì throw.
 */
export function resolveToolAsset(
  tool: ManifestTool,
  hostPlatform: string,
  hostArch: string,
): ToolAsset {
  const asset = tool.assets?.[`${hostPlatform}/${hostArch}`];

  if (asset === undefined) {
    throw new Error(
      `No asset for host ${hostPlatform}/${hostArch}; supported hosts: ${tool.assets === undefined ? 'none' : Object.keys(tool.assets).join(', ')}`,
    );
  }

  return asset;
}

function assertSafeArchivePath(executable: string): void {
  if (
    isAbsolute(executable) ||
    executable.split(/[\\/]/).includes('..') ||
    executable.includes('\0')
  ) {
    throw new Error(
      `Unsafe executable path in archive: '${executable}' (absolute or contains '..')`,
    );
  }
}

/**
 * Chạy binary với args, trả stdout. Dùng `run` (arg array) để tránh shell
 * interpolation. Exit khác 0 hoặc binary không chạy nổi vẫn throw: probe chỉ
 * tin stdout khi binary thoát sạch.
 * @returns stdout của tiến trình.
 */
export async function runVersionProbe(
  binaryPath: string,
  args: readonly string[],
): Promise<string> {
  const result = await run([binaryPath, ...args], { timeoutMs: 30_000 });

  if (result.spawnError !== undefined) {
    throw result.spawnError;
  }

  if (result.status !== 0) {
    throw new Error(
      result.stderr.trim() || `exited with status ${result.status}`,
    );
  }

  return result.stdout;
}

export async function verifyVersion(
  binaryPath: string,
  tool: ManifestTool,
): Promise<void> {
  let output: string;

  try {
    output = await runVersionProbe(
      binaryPath,
      tool.version_args ?? ['--version'],
    );
  } catch (error) {
    throw new Error(`Failed to execute ${binaryPath}: ${errorMessage(error)}`, {
      cause: error,
    });
  }

  if (!output.includes(tool.version)) {
    throw new Error(
      `Version mismatch for ${binaryPath}: expected '${tool.version}' in output, got: ${JSON.stringify(output.trim().slice(0, 200))}`,
    );
  }
}

function sha256Hex(contents: Buffer): string {
  return createHash('sha256').update(contents).digest('hex');
}

/**
 * Verify checksum của artifact trước khi xử lý tiếp vì đây là ranh giới tin cậy của cơ
 * chế. Ném lỗi khi lệch.
 */
function assertChecksum(
  label: string,
  expected: string,
  contents: Buffer,
): void {
  const actual = sha256Hex(contents);

  if (actual !== expected) {
    throw new Error(
      `Checksum mismatch for ${label}: expected sha256 ${expected}, got ${actual}`,
    );
  }
}

/**
 * Chạy `fn` trong khi giữ một lock file nguyên tử (`wx` create) tại `lockPath`.
 *
 * Lock mồn một lần chạy chết giữa chừng được nhận là stale sau 10 phút (mtime)
 * và bị lấy lại qua rename (không rm vì rm trần sẽ xóa lock của chủ mới trong
 * cửa sổ race); trong thời gian đó caller chờ với poll 100ms. Chủ giữ lock chỉ
 * được xóa lock khi file vẫn là file mình tạo (so inode) để tránh xóa lock của
 * chủ khác sau khi bị lấy lại.
 * @returns Giá trị trả về của `fn`.
 */
export async function withLock<T>(
  lockPath: string,
  fn: () => Promise<T>,
): Promise<T> {
  await mkdir(dirname(lockPath), { recursive: true });

  const lockHandle = await acquireLock(lockPath),
    lockStat = await lockHandle.stat();

  try {
    return await fn();
  } finally {
    await lockHandle.close();

    // Chỉ xóa khi lock chưa bị lấy lại: so inode của file hiện tại với file
    // mình tạo. Khác inode nghĩa là chủ khác đang giữ, nên không đụng.
    const current = await lstatOrNull(lockPath);

    if (current !== null && current.ino === lockStat.ino) {
      await rm(lockPath, { force: true });
    }
  }
}

/**
 * Mở lock file nguyên tử (`wx` create); EEXIST thì chờ (poll 100ms) hoặc lấy
 * lại lock stale (mtime trên 10 phút vì chủ cũ đã chết giữa chừng khi cài).
 *
 * Takeover qua rename sang tên duy nhất thay vì rm: một rm trần trong cửa sổ
 * giữa `lstat` già và `open` mới có thể xóa nhầm lock vừa được một chủ thứ ba
 * tạo. Rename di chuyển nguyên khối file cũ; `open` `'wx'` sau đó chỉ thành
 * công khi không ai khác đã tạo lock mới.
 * @returns FileHandle của lock đã giữ.
 */
async function acquireLock(lockPath: string): Promise<FileHandle> {
  for (;;) {
    try {
      return await open(lockPath, 'wx');
    } catch (error) {
      if (!hasCode(error, 'EEXIST')) {
        throw error;
      }

      const stat = await lstatOrNull(lockPath);

      if (stat !== null && Date.now() - stat.mtimeMs > 10 * 60 * 1000) {
        // Stale lock: chủ cũ đã chết giữa chừng; rename để chiếm rồi mở lại.
        const stolen = `${lockPath}.${process.pid}.${Date.now()}.stolen`;

        try {
          await rename(lockPath, stolen);
          await rm(stolen, { force: true });
        } catch {
          // Rename lỗi nghĩa là một chủ khác đã can thiệp vào lock; quay lại
          // vòng lặp và thử theo cách bình thường.
        }

        continue;
      }

      await sleep(100);
    }
  }
}

async function sleep(ms: number): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function linkBinary(
  binaryPath: string,
  linkPath: string,
): Promise<void> {
  const existing = await lstatOrNull(linkPath);

  if (
    existing !== null &&
    existing.isSymbolicLink() &&
    (await readlink(linkPath)) === binaryPath
  ) {
    return;
  }

  await mkdir(dirname(linkPath), { recursive: true });

  // Đổi symlink bằng rename thay vì rm-then-symlink: rename thay thế nguyên
  // khối trong một bước hệt file, nên một devtools spawn giữa lúc relink không
  // bao giờ thấy cửa sổ link vắng mặt (ENOENT).
  const tempLink = `${linkPath}.${process.pid}.${Date.now()}.link`;

  await symlink(binaryPath, tempLink);
  await rename(tempLink, linkPath);
}

export async function installTool(
  name: string,
  tool: ManifestTool,
  dirs: ToolDirs,
  fetchFn: typeof fetch = fetch,
  runFn: typeof run = run,
): Promise<InstallResult> {
  if (tool.kind === 'venv') {
    return installVenvTool(name, tool, dirs, runFn);
  }

  return installBinaryTool(name, tool, dirs, fetchFn);
}

/**
 * Cache hit của tool venv: binary entry point tồn tại, metadata version khớp
 * manifest và probe version còn chạy được. Không so checksum nào — nội dung
 * venv thay đổi hợp lệ theo cây dependency của pip.
 * @returns `true` khi venv còn dùng được đúng version đã pin.
 */
async function isHealthyVenv(
  binaryPath: string,
  metadataPath: string,
  tool: ManifestTool,
): Promise<boolean> {
  const binaryStat = await lstatOrNull(binaryPath);

  if (!binaryStat?.isFile()) {
    return false;
  }

  try {
    const metadata = JSON.parse(await readFile(metadataPath, 'utf8')) as {
      version?: string;
    };

    if (metadata.version !== tool.version) {
      return false;
    }

    await verifyVersion(binaryPath, tool);

    return true;
  } catch {
    return false;
  }
}

/**
 * Cài tool `kind: 'venv'`: tạo venv bằng `python3` hệ thống, pip install
 * `package==version`, probe version entry point rồi mới ghi metadata — venv
 * lỗi không được nhận là cache entry. Không có checksum artifact: integrity
 * thuộc về PyPI/pip (xem doc của `kind`).
 * @returns `'cached'` khi venv còn healthy, `'downloaded'` khi vừa cài mới.
 */
async function installVenvTool(
  name: string,
  tool: ManifestTool,
  dirs: ToolDirs,
  runFn: typeof run,
): Promise<InstallResult> {
  const hostDir = join(
      dirs.cacheRoot,
      name,
      tool.version,
      `${platform()}-${arch()}`,
    ),
    venvDir = join(hostDir, 'venv'),
    binaryPath = join(venvDir, 'bin', name),
    linkPath = join(dirs.binDir, name),
    metadataPath = `${binaryPath}.json`,
    packageSpec = `${tool.package}==${tool.version}`;

  return withLock(`${hostDir}.lock`, async () => {
    if (await isHealthyVenv(binaryPath, metadataPath, tool)) {
      await linkBinary(binaryPath, linkPath);

      return 'cached';
    }

    await rm(hostDir, { force: true, recursive: true });
    await mkdir(hostDir, { recursive: true });

    await runVenvStep(runFn, ['python3', '-m', 'venv', venvDir], name);
    await runVenvStep(
      runFn,
      [
        join(venvDir, 'bin', 'python3'),
        '-m',
        'pip',
        'install',
        '--disable-pip-version-check',
        packageSpec,
      ],
      packageSpec,
    );

    await verifyVersion(binaryPath, tool);

    await writeFile(metadataPath, JSON.stringify({ version: tool.version }));

    await linkBinary(binaryPath, linkPath);

    return 'downloaded';
  });
}

/**
 * Chạy một bước cài venv; exit khác 0 hoặc spawn lỗi đều throw với stderr gốc
 * vì cài nửa chừng phải dừng trước khi metadata được ghi.
 */
async function runVenvStep(
  runFn: typeof run,
  argv: readonly string[],
  label: string,
): Promise<void> {
  const result = await runFn([...argv], { timeoutMs: 600_000 });

  if (result.spawnError !== undefined) {
    throw result.spawnError;
  }

  if (result.status !== 0) {
    throw new Error(
      `Failed to install ${label}: ${result.stderr.trim() || `exited with status ${result.status}`}`,
    );
  }
}

async function installBinaryTool(
  name: string,
  tool: ManifestTool,
  dirs: ToolDirs,
  fetchFn: typeof fetch,
): Promise<InstallResult> {
  const hostKey = `${platform()}-${arch()}`,
    asset = resolveToolAsset(tool, platform(), arch()),
    hostDir = join(dirs.cacheRoot, name, tool.version, hostKey),
    binaryPath = join(hostDir, name),
    linkPath = join(dirs.binDir, name),
    metadataPath = `${binaryPath}.json`;

  return withLock(`${hostDir}.lock`, async () => {
    if (await isValidCacheEntry(binaryPath, metadataPath, tool, asset)) {
      await linkBinary(binaryPath, linkPath);

      return 'cached';
    }

    await rm(hostDir, { force: true, recursive: true });
    await mkdir(hostDir, { recursive: true });

    // 600s như ngân sách venv: call này stream body multi-MB (abort giết cả
    // body chứ không chỉ headers) nên không được dùng timeout nhỏ; không có
    // timeout thì server đình trệ treo install mãi mãi trong khi giữ lock.
    const response = await fetchFn(asset.url, {
      signal: AbortSignal.timeout(600_000),
    });

    if (!response.ok) {
      throw new Error(
        `Download failed for ${name} ${tool.version}: ${response.status} ${response.url}`,
      );
    }

    const contents = Buffer.from(await response.arrayBuffer());

    // Ranh giới tin cậy: không byte nào của artifact được ghi ra đĩa trước khi
    // checksum khớp.
    assertChecksum(asset.url, asset.sha256, contents);

    if (asset.archive === 'raw') {
      const downloadPath = `${binaryPath}.download`;

      // 'wx' thay vì writeFile 'w': không đi theo symlink đã bị cài sẵn và
      // không cắt cụt đích của nó vì staging state thuộc sở hữu của installer.
      const downloadHandle = await open(downloadPath, 'wx', 0o755);

      try {
        await downloadHandle.writeFile(contents);
      } finally {
        await downloadHandle.close();
      }

      await rename(downloadPath, binaryPath);
    } else {
      const executable = asset.executable;

      if (executable === undefined) {
        throw new Error(
          `Asset for ${name} ${hostKey}: tar.gz archive requires 'executable' path`,
        );
      }

      assertSafeArchivePath(executable);

      // Dùng `tar` hệ thống vì có sẵn trên Linux/macOS.
      const stagingDir = join(hostDir, 'staging'),
        archivePath = join(hostDir, 'artifact.tar.gz');

      await writeFile(archivePath, contents);
      await mkdir(stagingDir, { recursive: true });
      const extraction = await run(
        ['tar', '-xzf', archivePath, '-C', stagingDir, executable],
        { cwd: stagingDir },
      );

      if (extraction.spawnError !== undefined) {
        throw extraction.spawnError;
      }

      if (extraction.status !== 0) {
        // tar hỏng phải dừng install tại đây, không để chmod/rename sau đó
        // ném ENOENT gây hiểu nhầm.
        throw new Error(
          `tar extraction failed: ${extraction.stderr.trim() || `tar exited with status ${extraction.status}`}`,
        );
      }

      await rm(archivePath, { force: true });
      await chmod(join(stagingDir, executable), 0o755);
      await rename(join(stagingDir, executable), binaryPath);
      await rm(stagingDir, { force: true, recursive: true });
    }

    const binarySha = sha256Hex(await readFile(binaryPath));

    // Probe version TRƯỚC khi ghi metadata: một binary không chạy được (thư
    // viện thiếu, file sai) không được phép trở thành cache entry hợp lệ.
    await verifyVersion(binaryPath, tool);

    await writeFile(
      metadataPath,
      JSON.stringify({
        artifactSha256: asset.sha256,
        binarySha256: binarySha,
        version: tool.version,
      } satisfies InstallMetadata),
    );

    await linkBinary(binaryPath, linkPath);

    return 'downloaded';
  });
}

/**
 * Cache hit chỉ khi binary + metadata cùng khớp: metadata version bằng manifest
 * version, checksum artifact trong metadata bằng checksum hiện tại của manifest
 * (bắt checksum lệch giữa hai lần chạy buộc tải lại), và checksum binary hiện
 * tại bằng checksum đã ghi trong metadata.
 * @returns `true` khi cache entry hợp lệ, có thể dùng lại.
 */
async function isValidCacheEntry(
  binaryPath: string,
  metadataPath: string,
  tool: ManifestTool,
  asset: ToolAsset,
): Promise<boolean> {
  const binaryStat = await lstatOrNull(binaryPath);

  if (!binaryStat?.isFile()) {
    return false;
  }

  let metadataRaw: string;

  try {
    metadataRaw = await readFile(metadataPath, 'utf8');
  } catch {
    return false;
  }

  let metadata: InstallMetadata;

  try {
    metadata = JSON.parse(metadataRaw) as InstallMetadata;
  } catch {
    return false;
  }

  if (metadata.version !== tool.version) {
    return false;
  }

  if (metadata.artifactSha256 !== asset.sha256) {
    return false;
  }

  return sha256Hex(await readFile(binaryPath)) === metadata.binarySha256;
}

export async function checkTool(
  name: string,
  tool: ManifestTool,
  dirs: ToolDirs,
): Promise<ToolStatus> {
  const hostKey = `${platform()}-${arch()}`,
    binaryPath =
      tool.kind === 'venv'
        ? join(dirs.cacheRoot, name, tool.version, hostKey, 'venv', 'bin', name)
        : join(dirs.cacheRoot, name, tool.version, hostKey, name),
    linkPath = join(dirs.binDir, name),
    metadataPath = `${binaryPath}.json`,
    asset =
      tool.kind === 'venv'
        ? undefined
        : resolveToolAsset(tool, platform(), arch());

  try {
    const binaryStat = await lstatOrNull(binaryPath);

    if (!binaryStat?.isFile()) {
      return {
        installed: false,
        name,
        problem: 'not installed',
        version: tool.version,
      };
    }

    const metadataRaw = await readFile(metadataPath, 'utf8'),
      metadata = JSON.parse(metadataRaw) as InstallMetadata;

    if (metadata.version !== tool.version) {
      throw new Error(
        `metadata version ${metadata.version} != manifest version ${tool.version}`,
      );
    }

    // Tool venv không có checksum artifact/binary để so (nội dung venv thay
    // đổi hợp lệ theo cây dependency); verifyVersion dưới mới là phép kiểm.
    if (asset !== undefined) {
      if (metadata.artifactSha256 !== asset.sha256) {
        throw new Error(
          `metadata artifact checksum ${metadata.artifactSha256} != manifest checksum ${asset.sha256}`,
        );
      }

      const currentSha = sha256Hex(await readFile(binaryPath));

      if (currentSha !== metadata.binarySha256) {
        throw new Error(
          `binary checksum ${currentSha} != metadata checksum ${metadata.binarySha256}`,
        );
      }
    }

    await verifyVersion(binaryPath, tool);

    // Cache hợp lệ chưa đủ: engine spawn qua `.toolchains/<name>` nên link
    // vắng/méo thì spawn vẫn ENOENT. Phải kiểm cả đích mà engine thực thi.
    const linkStat = await lstatOrNull(linkPath);

    if (!linkStat?.isSymbolicLink()) {
      return {
        installed: false,
        name,
        problem: 'symlink missing',
        version: tool.version,
      };
    }

    const target = await readlink(linkPath);

    if (target !== binaryPath) {
      const targetExists = (await lstatOrNull(target)) !== null;

      return {
        installed: false,
        name,
        problem: targetExists ? 'symlink mismatch' : 'symlink dangling',
        version: tool.version,
      };
    }

    return { installed: true, name, problem: null, version: tool.version };
  } catch (error) {
    return {
      installed: false,
      name,
      problem: errorMessage(error),
      version: tool.version,
    };
  }
}

/**
 * Resolve đường dẫn binary đã cài của một tool; không fallback sang system PATH.
 * @returns Đường dẫn tuyệt đối của binary trong cache.
 */
export function whichTool(
  name: string,
  tool: ManifestTool,
  dirs: ToolDirs,
): string {
  const binaryPath = join(
    dirs.cacheRoot,
    name,
    tool.version,
    `${platform()}-${arch()}`,
    ...(tool.kind === 'venv'
      ? (['venv', 'bin', name] as const)
      : ([name] as const)),
  );

  return binaryPath;
}

/**
 * Dựng `ToolDirs` từ env: cache root tôn trọng `XDG_CACHE_HOME`, bin dir mặc
 * định là `.toolchains` trong workspace (nằm ngoài `node_modules` vì pnpm sở
 * hữu và tạo lại `.bin` sau mỗi lần install), có thể override bằng
 * `TOOLCHAIN_MANAGER_BIN_DIR`.
 * @returns Dirs cho installer.
 */
export function resolveDirs(workspaceRoot: string): ToolDirs {
  const cacheRoot = join(
    process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'),
    'ecoma-io/toolchain',
  );

  return {
    binDir:
      process.env.TOOLCHAIN_MANAGER_BIN_DIR ??
      join(workspaceRoot, '.toolchains'),
    cacheRoot,
  };
}

export async function loadManifest(
  manifestPath: string,
): Promise<ToolchainManifest> {
  const contents = await readFile(manifestPath, 'utf8');

  return parseManifest(contents);
}

/**
 * Lọc entry của manifest theo danh sách tên; ném lỗi khi tên không tồn tại.
 * @returns Cặp `[name, tool]` đã chọn, theo thứ tự trong manifest.
 */
export function selectTools(
  manifest: ToolchainManifest,
  names?: readonly string[],
): [string, ManifestTool][] {
  const all = Object.entries(manifest.tools);

  if (names === undefined || names.length === 0) {
    return all;
  }

  for (const name of names) {
    if (!(name in manifest.tools)) {
      throw new Error(
        `Unknown tool '${name}' in manifest; available tools: ${all.map(([n]) => n).join(', ')}`,
      );
    }
  }

  return all.filter(([name]) => names.includes(name));
}
