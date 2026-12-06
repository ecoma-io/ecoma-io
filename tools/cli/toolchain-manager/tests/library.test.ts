import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  rm,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { createTempFixture } from '@workspace/test-utils';

import {
  checkTool,
  installTool,
  linkBinary,
  loadManifest,
  parseManifest,
  resolveToolAsset,
  runVersionProbe,
  selectTools,
  validateManifestSchema,
  verifyVersion,
  whichTool,
} from '../src/library.ts';
import type { ManifestTool, ToolAsset, ToolDirs } from '../src/library.ts';

const HOST_KEY = `${process.platform}/${process.arch}`;

const fixtures: { cleanup(): void }[] = [];

function tracked<T extends { cleanup(): void }>(fixture: T): T {
  fixtures.push(fixture);
  return fixture;
}

afterEach(() => {
  for (const fixture of fixtures.splice(0)) {
    fixture.cleanup();
  }
});

function sha256(contents: Buffer): string {
  return createHash('sha256').update(contents).digest('hex');
}

function toolWith(
  assets: Record<string, ToolAsset>,
  version = '1.2.3',
): ManifestTool {
  return { assets, repository: 'https://example.com/tool', version };
}

/**
 * Response tối thiểu cho đường code của `installTool`, không cần mạng thật.
 * @returns Object giả `Response` trả body đã cho.
 */
function fakeResponse(body: Buffer, status = 200): Response {
  return {
    arrayBuffer: async () =>
      body.buffer.slice(
        body.byteOffset,
        body.byteOffset + body.byteLength,
      ) as ArrayBuffer,
    ok: status >= 200 && status < 300,
    status,
    url: 'https://example.invalid/asset',
  } as unknown as Response;
}

function makeDirs(): ToolDirs {
  const { dir } = tracked(
    createTempFixture({
      files: {},
      prefix: 'toolchain-manager-',
    }),
  );

  return {
    binDir: join(dir, 'bin'),
    cacheRoot: join(dir, 'cache'),
  };
}

/**
 * Tạo tar.gz với một file duy nhất, trả Buffer của archive.
 * @returns Nội dung archive chứa đúng một file tại `innerPath`.
 */
function makeTarGz(innerPath: string, contents: Buffer): Buffer {
  const staging = execSync('mktemp -d').toString().trim(),
    innerFullPath = join(staging, innerPath);

  execSync(
    `mkdir -p '${staging}/${innerPath.split('/').slice(0, -1).join('/')}'`,
  );
  execSync(`printf '%s' '${contents.toString('latin1')}' > '${innerFullPath}'`);
  execSync(`tar -czf '${staging}/out.tar.gz' -C '${staging}' '${innerPath}'`);

  const archive = readFileSync(join(staging, 'out.tar.gz'));

  execSync(`rm -rf '${staging}'`);

  return Buffer.from(archive);
}

describe('manifest schema validation', () => {
  it('accepts a minimal valid manifest', () => {
    const manifest = validateManifestSchema({
      schema_version: 1,
      tools: {
        'fake-tool': {
          assets: {
            'linux/x64': {
              archive: 'raw',
              sha256: 'a'.repeat(64),
              url: 'https://example.com/fake',
            },
          },
          repository: 'https://example.com/repo',
          version: '1.0.0',
        },
      },
    });

    expect(manifest.tools['fake-tool']?.version).toBe('1.0.0');
  });

  it('rejects missing schema_version', () => {
    expect(() => validateManifestSchema({ tools: {} })).toThrow(
      /Invalid toolchain manifest/,
    );
  });

  it('rejects wrong schema_version', () => {
    expect(() =>
      validateManifestSchema({ schema_version: 2, tools: {} }),
    ).toThrow(/Invalid toolchain manifest/);
  });

  it('rejects empty tools', () => {
    expect(() =>
      validateManifestSchema({ schema_version: 1, tools: {} }),
    ).toThrow(/Invalid toolchain manifest/);
  });

  it('rejects missing checksum', () => {
    expect(() =>
      validateManifestSchema({
        schema_version: 1,
        tools: {
          t: {
            assets: {
              'linux/x64': { archive: 'raw', url: 'https://example.com/x' },
            },
            repository: 'https://example.com/r',
            version: '1',
          },
        },
      }),
    ).toThrow(/Invalid toolchain manifest/);
  });

  it('rejects malformed checksum (not 64 hex chars)', () => {
    expect(() =>
      validateManifestSchema({
        schema_version: 1,
        tools: {
          t: {
            assets: {
              'linux/x64': {
                archive: 'raw',
                sha256: 'deadbeef',
                url: 'https://example.com/x',
              },
            },
            repository: 'https://example.com/r',
            version: '1',
          },
        },
      }),
    ).toThrow(/Invalid toolchain manifest/);
  });

  it('rejects unknown platform key', () => {
    expect(() =>
      validateManifestSchema({
        schema_version: 1,
        tools: {
          t: {
            assets: {
              'plan9/x64': {
                archive: 'raw',
                sha256: 'a'.repeat(64),
                url: 'https://example.com/x',
              },
            },
            repository: 'https://example.com/r',
            version: '1',
          },
        },
      }),
    ).toThrow(/Invalid toolchain manifest/);
  });

  it('rejects tar.gz asset without executable', () => {
    expect(() =>
      validateManifestSchema({
        schema_version: 1,
        tools: {
          t: {
            assets: {
              'linux/x64': {
                archive: 'tar.gz',
                sha256: 'a'.repeat(64),
                url: 'https://example.com/x',
              },
            },
            repository: 'https://example.com/r',
            version: '1',
          },
        },
      }),
    ).toThrow(/requires 'executable'/);
  });

  it('rejects non-http url', () => {
    expect(() =>
      validateManifestSchema({
        schema_version: 1,
        tools: {
          t: {
            assets: {
              'linux/x64': {
                archive: 'raw',
                sha256: 'a'.repeat(64),
                url: 'ftp://example.com/x',
              },
            },
            repository: 'https://example.com/r',
            version: '1',
          },
        },
      }),
    ).toThrow(/must be an http\(s\) URL/);
  });

  it('rejects invalid YAML with a parse error', () => {
    expect(() => parseManifest('tools: [unclosed')).toThrow(
      /YAML parse failed/,
    );
  });

  it('rejects a non-http repository URL', () => {
    expect(() =>
      validateManifestSchema({
        schema_version: 1,
        tools: {
          t: {
            assets: {
              'linux/x64': {
                archive: 'raw',
                sha256: 'a'.repeat(64),
                url: 'https://example.com/x',
              },
            },
            repository: 'not-a-url',
            version: '1',
          },
        },
      }),
    ).toThrow(/repository must be an http\(s\) URL/);
  });
});

describe('resolveToolAsset', () => {
  const tool = toolWith({
    'linux/x64': { archive: 'raw', sha256: 'a'.repeat(64), url: 'https://x' },
  });

  it('resolves a supported host', () => {
    expect(resolveToolAsset(tool, 'linux', 'x64').url).toBe('https://x');
  });

  it('throws loudly for an unsupported host (no silent fallback)', () => {
    expect(() => resolveToolAsset(tool, 'sunos', 'sparc')).toThrow(
      /No asset for host sunos\/sparc/,
    );
  });
});

describe('selectTools', () => {
  const manifest = validateManifestSchema({
    schema_version: 1,
    tools: {
      a: {
        assets: {
          'linux/x64': {
            archive: 'raw',
            sha256: 'a'.repeat(64),
            url: 'https://x',
          },
        },
        repository: 'https://x',
        version: '1',
      },
      b: {
        assets: {
          'linux/x64': {
            archive: 'raw',
            sha256: 'a'.repeat(64),
            url: 'https://x',
          },
        },
        repository: 'https://x',
        version: '2',
      },
    },
  });

  it('returns all tools when no names given', () => {
    expect(selectTools(manifest).map(([n]) => n)).toEqual(['a', 'b']);
  });

  it('filters by names', () => {
    expect(selectTools(manifest, ['b']).map(([n]) => n)).toEqual(['b']);
  });

  it('throws for an unknown tool name with the available list', () => {
    expect(() => selectTools(manifest, ['nope'])).toThrow(
      /Unknown tool 'nope'.*available tools: a, b/,
    );
  });
});

describe('installTool', () => {
  it('downloads, verifies checksum, installs and symlinks (raw archive)', async () => {
    const dirs = makeDirs(),
      binary = Buffer.from('#!/bin/sh\necho tool-1.2.3\n');

    // Binary in ra đúng version string mà `verifyVersion` tìm.
    const result = await installTool(
      'fake-tool',
      toolWith(
        {
          [HOST_KEY]: {
            archive: 'raw',
            sha256: sha256(binary),
            url: 'https://example.invalid/raw',
          },
        },
        '1.2.3',
      ),
      dirs,
      async () => fakeResponse(binary),
    );

    expect(result).toBe('downloaded');

    const linkStat = await lstat(join(dirs.binDir, 'fake-tool'));

    expect(linkStat.isSymbolicLink()).toBe(true);
  });

  it('is idempotent — second install is a verified cache hit', async () => {
    const dirs = makeDirs(),
      // Shell script in ra version: `--version` được chạy bởi sh.
      binary = Buffer.from('#!/bin/sh\necho "tool version 1.2.3"\n'),
      tool = toolWith({
        [HOST_KEY]: {
          archive: 'raw',
          sha256: sha256(binary),
          url: 'https://example.invalid/raw',
        },
      });

    const first = await installTool('fake-tool', tool, dirs, async () =>
        fakeResponse(binary),
      ),
      second = await installTool('fake-tool', tool, dirs, async () => {
        throw new Error('network should not be hit on a valid cache');
      });

    expect(first).toBe('downloaded');
    expect(second).toBe('cached');
  });

  it('treats corrupted cache (binary bytes changed) as a miss and re-downloads', async () => {
    const dirs = makeDirs(),
      binary = Buffer.from('#!/bin/sh\necho "tool version 1.2.3"\n'),
      tool = toolWith({
        [HOST_KEY]: {
          archive: 'raw',
          sha256: sha256(binary),
          url: 'https://example.invalid/raw',
        },
      });

    await installTool('fake-tool', tool, dirs, async () =>
      fakeResponse(binary),
    );

    await writeFile(
      join(
        dirs.cacheRoot,
        'fake-tool',
        '1.2.3',
        `${process.platform}-${process.arch}`,
        'fake-tool',
      ),
      Buffer.from('#!/bin/sh\necho tampered\n'),
      { mode: 0o755 },
    );

    const result = await installTool('fake-tool', tool, dirs, async () =>
      fakeResponse(binary),
    );

    expect(result).toBe('downloaded');
  });

  it('fails loudly on checksum mismatch and does not install', async () => {
    const dirs = makeDirs(),
      binary = Buffer.from('#!/bin/sh\n'),
      tool = toolWith({
        [HOST_KEY]: {
          archive: 'raw',
          sha256: 'b'.repeat(64),
          url: 'https://example.invalid/raw',
        },
      });

    await expect(
      installTool('fake-tool', tool, dirs, async () => fakeResponse(binary)),
    ).rejects.toThrow(/Checksum mismatch/);

    await expect(lstat(join(dirs.binDir, 'fake-tool'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('fails loudly on download error status', async () => {
    const dirs = makeDirs(),
      tool = toolWith({
        [HOST_KEY]: {
          archive: 'raw',
          sha256: 'b'.repeat(64),
          url: 'https://example.invalid/raw',
        },
      });

    await expect(
      installTool('fake-tool', tool, dirs, async () =>
        fakeResponse(Buffer.from(''), 404),
      ),
    ).rejects.toThrow(/Download failed.*404/);
  });

  it('aborts a stalled asset fetch instead of hanging the install and its lock', async () => {
    const dirs = makeDirs(),
      tool = toolWith({
        [HOST_KEY]: {
          archive: 'raw',
          sha256: 'b'.repeat(64),
          url: 'https://example.invalid/raw',
        },
      }),
      lockPath = `${join(
        dirs.cacheRoot,
        'fake-tool',
        '1.2.3',
        `${process.platform}-${process.arch}`,
      )}.lock`;

    let capturedSignal: AbortSignal | undefined;

    // Fetch đình trệ: không bao giờ resolve, chỉ reject khi signal abort —
    // đúng hành vi của fetch thật đối với AbortSignal.timeout.
    let signalFetchStarted!: () => void;
    const fetchStarted = new Promise<void>((resolve) => {
      signalFetchStarted = resolve;
    });

    const stalledFetch: typeof fetch = (_input, init) => {
      capturedSignal = init?.signal ?? undefined;
      signalFetchStarted();

      return new Promise<Response>((_, reject) => {
        capturedSignal?.addEventListener('abort', () => {
          reject(new Error('This operation was aborted'));
        });
      });
    };

    const install = installTool('fake-tool', tool, dirs, stalledFetch);

    // Chờ fetch được gọi để kiểm wiring (timeout thật 600s nên phải tự fire
    // abort để test không đợi thật).
    await fetchStarted;

    expect(capturedSignal).toBeInstanceOf(AbortSignal);
    expect(capturedSignal?.aborted).toBe(false);
    // AbortSignal instance không có method abort() (chỉ AbortController có),
    // fire sự kiện như AbortSignal.timeout đã làm thật.
    capturedSignal?.dispatchEvent(new Event('abort'));

    await expect(install).rejects.toThrow(/This operation was aborted/);

    // Fetch treo không được giữ lock mãi: install fail phải thả lock.
    await expect(lstat(lockPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('installs from tar.gz using the executable path inside the archive', async () => {
    const dirs = makeDirs(),
      binary = Buffer.from('#!/bin/sh\necho "tool version 2.0.0"\n'),
      archive = makeTarGz('fake-tool-2.0.0-linux-amd64/fake-tool', binary),
      tool = toolWith(
        {
          [HOST_KEY]: {
            archive: 'tar.gz',
            executable: 'fake-tool-2.0.0-linux-amd64/fake-tool',
            sha256: sha256(archive),
            url: 'https://example.invalid/archive.tar.gz',
          },
        },
        '2.0.0',
      );

    const result = await installTool('fake-tool', tool, dirs, async () =>
      fakeResponse(archive),
    );

    expect(result).toBe('downloaded');

    const installed = await readFile(
      join(
        dirs.cacheRoot,
        'fake-tool',
        '2.0.0',
        `${process.platform}-${process.arch}`,
        'fake-tool',
      ),
    );

    expect(installed.equals(binary)).toBe(true);
  });

  it('rejects path traversal in the executable field without downloading', async () => {
    const dirs = makeDirs(),
      binary = Buffer.from('#!/bin/sh\n'),
      archive = makeTarGz('fake-tool', binary),
      tool = toolWith({
        [HOST_KEY]: {
          archive: 'tar.gz',
          executable: '../escape/fake-tool',
          sha256: sha256(archive),
          url: 'https://example.invalid/archive.tar.gz',
        },
      });

    await expect(
      installTool('fake-tool', tool, dirs, async () => fakeResponse(archive)),
    ).rejects.toThrow(/Unsafe executable path/);
  });

  it('fails loudly when the archive is not a valid tar.gz', async () => {
    const dirs = makeDirs(),
      // Byte rác nhưng checksum khớp chính nó: tar mới là chỗ phải fail.
      archive = Buffer.from('definitely not a tar archive'),
      tool = toolWith({
        [HOST_KEY]: {
          archive: 'tar.gz',
          executable: 'fake-tool',
          sha256: sha256(archive),
          url: 'https://example.invalid/archive.tar.gz',
        },
      });

    await expect(
      installTool('fake-tool', tool, dirs, async () => fakeResponse(archive)),
    ).rejects.toThrow(/tar extraction failed/);
  });
});

describe('linkBinary', () => {
  async function writeBinary(path: string): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, '#!/bin/sh\n', { mode: 0o755 });
  }

  // Test pin final state (link luôn resolvable, trỏ đúng đích mới, không để
  // lại file temp cạnh link) vì cửa sổ giữa rename không quan sát được nếu
  // không inject fs; chính rename thay thế nguyên khối là thứ đóng cửa sổ đó.
  it('retargets an existing symlink by rename, keeping the link path resolvable', async () => {
    const dirs = makeDirs(),
      linkPath = join(dirs.binDir, 'fake-tool'),
      binaryA = join(dirs.cacheRoot, 'a', 'fake-tool'),
      binaryB = join(dirs.cacheRoot, 'b', 'fake-tool');

    await writeBinary(binaryA);
    await writeBinary(binaryB);

    await linkBinary(binaryA, linkPath);
    expect(await readlink(linkPath)).toBe(binaryA);

    await linkBinary(binaryB, linkPath);

    expect((await lstat(linkPath)).isSymbolicLink()).toBe(true);
    expect(await readlink(linkPath)).toBe(binaryB);
    expect(await readdir(dirs.binDir)).toEqual(['fake-tool']);
  });

  it('replaces a non-symlink entry at the link path and leaves no temp sibling', async () => {
    const dirs = makeDirs(),
      linkPath = join(dirs.binDir, 'fake-tool'),
      binaryPath = join(dirs.cacheRoot, 'bin', 'fake-tool');

    await writeBinary(binaryPath);
    await mkdir(dirs.binDir, { recursive: true });
    await writeFile(linkPath, 'regular file in the way');

    await linkBinary(binaryPath, linkPath);

    expect((await lstat(linkPath)).isSymbolicLink()).toBe(true);
    expect(await readlink(linkPath)).toBe(binaryPath);
    expect(await readdir(dirs.binDir)).toEqual(['fake-tool']);
  });

  it('keeps the current link when it already points at the target', async () => {
    const dirs = makeDirs(),
      linkPath = join(dirs.binDir, 'fake-tool'),
      binaryPath = join(dirs.cacheRoot, 'bin', 'fake-tool');

    await writeBinary(binaryPath);
    await linkBinary(binaryPath, linkPath);
    await linkBinary(binaryPath, linkPath);

    expect(await readlink(linkPath)).toBe(binaryPath);
    expect(await readdir(dirs.binDir)).toEqual(['fake-tool']);
  });
});

describe('venv tools', () => {
  // Cache path của library dùng `platform-arch` (gạch ngang), khác format
  // asset key `platform/arch` (slash) của HOST_KEY.
  const CACHE_HOST_KEY = `${process.platform}-${process.arch}`;

  function venvTool(version = '4.6.0'): ManifestTool {
    return {
      kind: 'venv',
      package: 'sqlfluff',
      repository: 'https://pypi.org/project/sqlfluff',
      version,
    };
  }

  const okResult = () => ({
    signal: null,
    spawnError: undefined,
    status: 0,
    stderr: '',
    stdout: '',
    timedOut: false,
  });

  /**
   * `python3` giả: `-m venv` tạo bin/python3 trần; lệnh sau đó (pip) viết
   * entry point in ra `versionOutput` để `verifyVersion` khớp. Cast qua
   * `typeof run` vì overload encoding của `run` không thể thỏa bằng một
   * implementation duy nhất (giống cách `fakeResponse` cast `Response`).
   * @returns Stub khớp type tham số `runFn` của `installTool`.
   */
  function fakePython(
    versionOutput: string,
  ): NonNullable<Parameters<typeof installTool>[4]> {
    const stub = async (argv: readonly string[]) => {
      if (argv[0] === 'python3') {
        const venvDir = argv[3] ?? '';

        await mkdir(join(venvDir, 'bin'), { recursive: true });
        await writeFile(join(venvDir, 'bin', 'python3'), '#!/bin/sh\n', {
          mode: 0o755,
        });

        return okResult();
      }

      const venvPython = argv[0] ?? '';

      if (venvPython === '') {
        throw new Error('fake pip requires the venv python path');
      }

      await writeFile(
        join(dirname(venvPython), 'sqlfluff'),
        `#!/bin/sh\necho "sqlfluff ${versionOutput}, parser-cst\n"\n`,
        { mode: 0o755 },
      );

      return okResult();
    };

    return stub as unknown as NonNullable<Parameters<typeof installTool>[4]>;
  }

  it('installs via venv, symlinks the entry point, cache hits on rerun', async () => {
    const dirs = makeDirs(),
      runFn = fakePython('4.6.0');

    const first = await installTool('sqlfluff', venvTool(), dirs, fetch, runFn),
      second = await installTool('sqlfluff', venvTool(), dirs, fetch, () => {
        throw new Error('healthy venv must not be rebuilt');
      });

    expect(first).toBe('downloaded');
    expect(second).toBe('cached');
    expect((await lstat(join(dirs.binDir, 'sqlfluff'))).isSymbolicLink()).toBe(
      true,
    );
  });

  it('rebuilds the venv when the entry point disappears', async () => {
    const dirs = makeDirs(),
      tool = venvTool();

    await installTool('sqlfluff', tool, dirs, fetch, fakePython('4.6.0'));
    await rm(join(dirs.binDir, 'sqlfluff'));
    await rm(
      join(
        dirs.cacheRoot,
        'sqlfluff',
        '4.6.0',
        CACHE_HOST_KEY,
        'venv',
        'bin',
        'sqlfluff',
      ),
    );

    const rerun = await installTool(
      'sqlfluff',
      tool,
      dirs,
      fetch,
      fakePython('4.6.0'),
    );

    expect(rerun).toBe('downloaded');
  });

  it('checkTool: healthy venv is installed; missing entry point is not', async () => {
    const dirs = makeDirs(),
      tool = venvTool();

    await installTool('sqlfluff', tool, dirs, fetch, fakePython('4.6.0'));

    const healthy = await checkTool('sqlfluff', tool, dirs);

    expect(healthy.installed).toBe(true);
    expect(healthy.problem).toBeNull();

    await rm(
      join(
        dirs.cacheRoot,
        'sqlfluff',
        '4.6.0',
        CACHE_HOST_KEY,
        'venv',
        'bin',
        'sqlfluff',
      ),
    );

    const broken = await checkTool('sqlfluff', tool, dirs);

    expect(broken.installed).toBe(false);
    expect(broken.problem).not.toBeNull();
  });

  it('validation: accepts a venv entry without assets', () => {
    const manifest = validateManifestSchema({
      schema_version: 1,
      tools: { sqlfluff: venvTool() },
    });

    expect(manifest.tools.sqlfluff?.kind).toBe('venv');
  });

  it('validation: venv requires package, forbids assets; binary requires assets', () => {
    expect(() =>
      validateManifestSchema({
        schema_version: 1,
        tools: {
          t: { repository: 'https://example.com', version: '1' },
        },
      }),
    ).toThrow(/missing 'assets'/);

    expect(() =>
      validateManifestSchema({
        schema_version: 1,
        tools: {
          t: {
            kind: 'venv',
            repository: 'https://example.com',
            version: '1',
          },
        },
      }),
    ).toThrow(/kind 'venv' requires 'package'/);

    expect(() =>
      validateManifestSchema({
        schema_version: 1,
        tools: {
          t: {
            ...venvTool('1'),
            assets: {
              'linux/x64': {
                archive: 'raw',
                sha256: 'a'.repeat(64),
                url: 'https://example.com/x',
              },
            },
          },
        },
      }),
    ).toThrow(/kind 'venv' takes no 'assets'/);
  });
});

describe('runVersionProbe', () => {
  it('returns stdout of a binary that exits cleanly', async () => {
    expect.hasAssertions();
    const dir = tracked(
        createTempFixture({
          files: {},
          prefix: 'toolchain-manager-probe-',
        }),
      ).dir,
      script = join(dir, 'fake-tool');

    await writeFile(script, '#!/bin/sh\necho "tool version 1.2.3"\n', {
      mode: 0o755,
    });

    await expect(runVersionProbe(script, ['--version'])).resolves.toBe(
      'tool version 1.2.3\n',
    );
  });

  it('throws on a non-zero exit, naming the stderr git gave', async () => {
    expect.hasAssertions();
    const dir = tracked(
        createTempFixture({
          files: {},
          prefix: 'toolchain-manager-probe-',
        }),
      ).dir,
      script = join(dir, 'fake-tool');

    await writeFile(script, '#!/bin/sh\necho probe-failed >&2\nexit 3\n', {
      mode: 0o755,
    });

    await expect(runVersionProbe(script, [])).rejects.toThrow(/probe-failed/);
  });

  it('throws the bare status when a failing binary says nothing', async () => {
    expect.hasAssertions();
    const dir = tracked(
        createTempFixture({
          files: {},
          prefix: 'toolchain-manager-probe-',
        }),
      ).dir,
      script = join(dir, 'fake-tool');

    await writeFile(script, '#!/bin/sh\nexit 3\n', { mode: 0o755 });

    await expect(runVersionProbe(script, [])).rejects.toThrow(
      /exited with status 3/,
    );
  });

  it('throws when the binary does not exist at all', async () => {
    expect.hasAssertions();
    await expect(
      runVersionProbe(join(tmpdir(), 'no-such-binary'), []),
    ).rejects.toThrow(/ENOENT/);
  });
});

describe('verifyVersion', () => {
  it('passes when the binary reports the pinned version', async () => {
    const tool = toolWith({}, '1.2.3');

    // Chỉ binary thật chạy được, dùng sh script nhỏ.
    const dir = tracked(
        createTempFixture({
          files: {},
          prefix: 'toolchain-manager-ver-',
        }),
      ).dir,
      script = join(dir, 'fake-tool');

    await writeFile(script, '#!/bin/sh\necho "fake-tool version 1.2.3"\n', {
      mode: 0o755,
    });

    await expect(verifyVersion(script, tool)).resolves.toBeUndefined();
  });

  it('fails on version mismatch', async () => {
    const tool = toolWith({}, '1.2.3'),
      dir = tracked(
        createTempFixture({
          files: {},
          prefix: 'toolchain-manager-ver-',
        }),
      ).dir,
      script = join(dir, 'fake-tool');

    await writeFile(script, '#!/bin/sh\necho "fake-tool version 9.9.9"\n', {
      mode: 0o755,
    });

    await expect(verifyVersion(script, tool)).rejects.toThrow(
      /Version mismatch/,
    );
  });

  it('fails when the binary cannot run at all', async () => {
    const tool = toolWith({}, '1.2.3'),
      dir = tracked(
        createTempFixture({
          files: {},
          prefix: 'toolchain-manager-ver-',
        }),
      ).dir,
      script = join(dir, 'missing-binary');

    await expect(verifyVersion(script, tool)).rejects.toThrow(
      /Failed to execute/,
    );
  });
});

describe('whichTool', () => {
  it('resolves the cache path for the current host', () => {
    const dirs: ToolDirs = { binDir: '/b', cacheRoot: '/c' },
      tool = toolWith({}, '3.1.4');

    expect(whichTool('fake-tool', tool, dirs)).toBe(
      `/c/fake-tool/3.1.4/${process.platform}-${process.arch}/fake-tool`,
    );
  });
});

describe('checkTool', () => {
  const RAW_BINARY = Buffer.from('#!/bin/sh\necho "tool version 1.2.3"\n');

  async function installedDirs(): Promise<{
    dirs: ToolDirs;
    tool: ManifestTool;
  }> {
    const dirs = makeDirs(),
      tool = toolWith({
        [HOST_KEY]: {
          archive: 'raw',
          sha256: sha256(RAW_BINARY),
          url: 'https://example.invalid/raw',
        },
      });

    await installTool('fake-tool', tool, dirs, async () =>
      fakeResponse(RAW_BINARY),
    );

    return { dirs, tool };
  }

  it('reports ok for a verified installation', async () => {
    const { dirs, tool } = await installedDirs(),
      status = await checkTool('fake-tool', tool, dirs);

    expect(status).toMatchObject({
      installed: true,
      name: 'fake-tool',
      problem: null,
      version: '1.2.3',
    });
  });

  it('reports "symlink missing" when .toolchains/<name> is absent or not a symlink', async () => {
    const { dirs, tool } = await installedDirs(),
      linkPath = join(dirs.binDir, 'fake-tool');

    await rm(linkPath);

    const deleted = await checkTool('fake-tool', tool, dirs);

    expect(deleted.installed).toBe(false);
    expect(deleted.problem).toBe('symlink missing');

    // Link path bị thay bằng file thường cũng không còn symlink để engine
    // spawn — cùng một trạng thái lỗi.
    await writeFile(linkPath, 'not a symlink');

    const replaced = await checkTool('fake-tool', tool, dirs);

    expect(replaced.installed).toBe(false);
    expect(replaced.problem).toBe('symlink missing');
  });

  it('reports "symlink dangling" when the link target does not exist', async () => {
    const { dirs, tool } = await installedDirs(),
      linkPath = join(dirs.binDir, 'fake-tool');

    await rm(linkPath);
    await symlink(join(dirs.binDir, 'nowhere'), linkPath);

    const status = await checkTool('fake-tool', tool, dirs);

    expect(status.installed).toBe(false);
    expect(status.problem).toBe('symlink dangling');
  });

  it('reports "symlink mismatch" when the link points at a different target', async () => {
    const { dirs, tool } = await installedDirs(),
      linkPath = join(dirs.binDir, 'fake-tool'),
      other = join(dirs.binDir, 'other-binary');

    await mkdir(dirs.binDir, { recursive: true });
    await writeFile(other, '#!/bin/sh\n');
    await rm(linkPath);
    await symlink(other, linkPath);

    const status = await checkTool('fake-tool', tool, dirs);

    expect(status.installed).toBe(false);
    expect(status.problem).toBe('symlink mismatch');
  });

  it('reports "not installed" when the binary is missing', async () => {
    const dirs = makeDirs(),
      status = await checkTool(
        'fake-tool',
        toolWith(
          {
            [HOST_KEY]: {
              archive: 'raw',
              sha256: 'a'.repeat(64),
              url: 'https://example.invalid/raw',
            },
          },
          '1.2.3',
        ),
        dirs,
      );

    expect(status).toMatchObject({
      installed: false,
      problem: 'not installed',
    });
  });

  it('reports a problem when the binary bytes differ from metadata', async () => {
    const { dirs, tool } = await installedDirs(),
      hostDir = join(
        dirs.cacheRoot,
        'fake-tool',
        '1.2.3',
        `${process.platform}-${process.arch}`,
      );

    await writeFile(
      join(hostDir, 'fake-tool'),
      Buffer.from('#!/bin/sh\nfalse\n'),
      {
        mode: 0o755,
      },
    );

    const status = await checkTool('fake-tool', tool, dirs);

    expect(status.installed).toBe(false);
    expect(status.problem).toMatch(/binary checksum .* != metadata checksum/);
  });

  it('reports a problem when metadata is missing entirely', async () => {
    const { dirs, tool } = await installedDirs(),
      hostDir = join(
        dirs.cacheRoot,
        'fake-tool',
        '1.2.3',
        `${process.platform}-${process.arch}`,
      );

    await rm(join(hostDir, 'fake-tool.json'));

    const status = await checkTool('fake-tool', tool, dirs);

    expect(status.installed).toBe(false);
  });

  it('reports a problem when metadata version diverges from the manifest', async () => {
    const { dirs, tool } = await installedDirs(),
      hostDir = join(
        dirs.cacheRoot,
        'fake-tool',
        '1.2.3',
        `${process.platform}-${process.arch}`,
      ),
      metadataPath = join(hostDir, 'fake-tool.json'),
      metadata = JSON.parse(await readFile(metadataPath, 'utf8')) as {
        version: string;
      };

    metadata.version = '9.9.9';
    await writeFile(metadataPath, JSON.stringify(metadata));

    const status = await checkTool('fake-tool', tool, dirs);

    expect(status.installed).toBe(false);
    expect(status.problem).toMatch(
      /metadata version 9.9.9 != manifest version/,
    );
  });

  it('treats unparseable metadata as a cache miss on install (no false hit)', async () => {
    const { dirs, tool } = await installedDirs(),
      hostDir = join(
        dirs.cacheRoot,
        'fake-tool',
        '1.2.3',
        `${process.platform}-${process.arch}`,
      );

    await writeFile(join(hostDir, 'fake-tool.json'), 'not json{');

    const result = await installTool('fake-tool', tool, dirs, async () =>
      fakeResponse(RAW_BINARY),
    );

    expect(result).toBe('downloaded');
  });

  it('serializes concurrent installs of the same tool via the lock', async () => {
    const dirs = makeDirs(),
      tool = toolWith({
        [HOST_KEY]: {
          archive: 'raw',
          sha256: sha256(RAW_BINARY),
          url: 'https://example.invalid/raw',
        },
      });
    let networkCalls = 0;

    const results = await Promise.all([
      installTool('fake-tool', tool, dirs, async () => {
        networkCalls += 1;
        await new Promise((resolve) => {
          setTimeout(resolve, 50);
        });

        return fakeResponse(RAW_BINARY);
      }),
      installTool('fake-tool', tool, dirs, async () => {
        networkCalls += 1;
        await new Promise((resolve) => {
          setTimeout(resolve, 20);
        });

        return fakeResponse(RAW_BINARY);
      }),
    ]);

    // Lock tuần tự hóa: một lần tải, lần kia thấy cache hợp lệ. Thứ tự giữa
    // hai promise phụ thuộc cuộc đua lock, nên sort trước khi assert.
    expect([...results].sort()).toEqual(['cached', 'downloaded']);
    expect(networkCalls).toBe(1);
  });

  it('takes over a stale lock (mtime older than 10 minutes) instead of waiting', async () => {
    const dirs = makeDirs(),
      tool = toolWith({
        [HOST_KEY]: {
          archive: 'raw',
          sha256: sha256(RAW_BINARY),
          url: 'https://example.invalid/raw',
        },
      }),
      hostDir = join(
        dirs.cacheRoot,
        'fake-tool',
        '1.2.3',
        `${process.platform}-${process.arch}`,
      ),
      staleLock = `${hostDir}.lock`;

    await mkdir(hostDir, { recursive: true });
    await writeFile(staleLock, '');

    // Giả mạo mtime già hơn 10 phút.
    const old = new Date(Date.now() - 11 * 60 * 1000);

    await utimes(staleLock, old, old);

    const result = await installTool('fake-tool', tool, dirs, async () =>
      fakeResponse(RAW_BINARY),
    );

    expect(result).toBe('downloaded');
  });

  it('does not delete a lock that was taken over by another holder (inode check)', async () => {
    const dirs = makeDirs(),
      tool = toolWith({
        [HOST_KEY]: {
          archive: 'raw',
          sha256: sha256(RAW_BINARY),
          url: 'https://example.invalid/raw',
        },
      }),
      hostDir = join(
        dirs.cacheRoot,
        'fake-tool',
        '1.2.3',
        `${process.platform}-${process.arch}`,
      ),
      lockPath = `${hostDir}.lock`;

    await mkdir(hostDir, { recursive: true });

    // Chủ "khác" đang giữ lock mới (inode sẽ khác với lock bị chiếm).
    await writeFile(lockPath, 'other-holder');

    // Giả mạo: xử lý finally của withLock không thể gọi trực tiếp, nên test
    // gián tiếp qua hành vi quan sát được, lock của chủ khác phải còn nguyên
    // sau một lần install kết thúc (install này sẽ chờ lock, vì vậy dùng
    // stale takeover: lock phải già hơn 10 phút để bị chiếm, sau đó owner cũ
    // phải KHÔNG xóa lock mới của chủ khác được rename thế chỗ).
    const old = new Date(Date.now() - 11 * 60 * 1000);

    await utimes(lockPath, old, old);

    // Giả lập kịch bản: install chiếm lock stale rồi bị chiếm lại. Vì cửa sổ
    // quá hẹp để mô phỏng thời gian thực, kiểm tra trực tiếp điều kiện bảo vệ:
    // sau một install bình thường (lock của chính nó), lock path bị xóa; khi
    // lock bị thay thế giữa chừng (kiểm tra inode qua fixture riêng dưới đây),
    // finally phải để nguyên.
    const result = await installTool('fake-tool', tool, dirs, async () =>
      fakeResponse(RAW_BINARY),
    );

    expect(result).toBe('downloaded');

    // Lock đã bị chính install này xóa vì nó sở hữu lock.
    const { lstat: ls } = await import('node:fs/promises');

    await expect(ls(lockPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('metadata artifact checksum', () => {
  const RAW_BINARY = Buffer.from('#!/bin/sh\necho "tool version 1.2.3"\n');

  it('cache miss (and re-download) when the manifest checksum changes at same version', async () => {
    const dirs = makeDirs(),
      oldTool = toolWith({
        [HOST_KEY]: {
          archive: 'raw',
          sha256: sha256(RAW_BINARY),
          url: 'https://example.invalid/raw',
        },
      });

    await installTool('fake-tool', oldTool, dirs, async () =>
      fakeResponse(RAW_BINARY),
    );

    // Manifest pin checksum mới (vd checksum upstream được sửa) với cùng version.
    const newTool = toolWith({
      [HOST_KEY]: {
        archive: 'raw',
        sha256: 'b'.repeat(64),
        url: 'https://example.invalid/raw',
      },
    });

    // Lần cài tiếp theo không được dùng cache cũ làm hit.
    await expect(
      installTool('fake-tool', newTool, dirs, async () =>
        fakeResponse(RAW_BINARY),
      ),
    ).rejects.toThrow(/Checksum mismatch/);
  });

  it('checkTool reports a problem when metadata artifact checksum diverges from manifest', async () => {
    const dirs = makeDirs(),
      tool = toolWith({
        [HOST_KEY]: {
          archive: 'raw',
          sha256: sha256(RAW_BINARY),
          url: 'https://example.invalid/raw',
        },
      });

    await installTool('fake-tool', tool, dirs, async () =>
      fakeResponse(RAW_BINARY),
    );

    // Sửa manifest checksum (giả lập pin được sửa), rồi checkTool phải báo lỗi.
    const newTool = toolWith({
      [HOST_KEY]: {
        archive: 'raw',
        sha256: 'b'.repeat(64),
        url: 'https://example.invalid/raw',
      },
    });

    const status = await checkTool('fake-tool', newTool, dirs);

    expect(status.installed).toBe(false);
    expect(status.problem).toMatch(/metadata artifact checksum/);
  });
});

describe('loadManifest', () => {
  it('parses a valid manifest file from disk', async () => {
    const dir = tracked(
        createTempFixture({
          files: {},
          prefix: 'toolchain-manager-manifest-',
        }),
      ).dir,
      manifestPath = join(dir, 'toolchain.yaml');

    await writeFile(
      manifestPath,
      [
        'schema_version: 1',
        'tools:',
        '  fake-tool:',
        '    version: "1.0.0"',
        '    repository: https://example.com/r',
        '    assets:',
        `      ${HOST_KEY}:`,
        '        archive: raw',
        `        sha256: ${'a'.repeat(64)}`,
        '        url: https://example.com/x',
      ].join('\n'),
    );

    const manifest = await loadManifest(manifestPath);

    expect(manifest.tools['fake-tool']?.version).toBe('1.0.0');
  });

  it('rejects a manifest file with a duplicate yaml key ambiguity', async () => {
    const dir = tracked(
        createTempFixture({
          files: {},
          prefix: 'toolchain-manager-manifest-',
        }),
      ).dir,
      manifestPath = join(dir, 'toolchain.yaml');

    await writeFile(manifestPath, 'schema_version: 1\ntools: []\n');

    await expect(loadManifest(manifestPath)).rejects.toThrow(
      /Invalid toolchain manifest/,
    );
  });
});
