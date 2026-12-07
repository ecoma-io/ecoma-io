import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { gitEnv } from '@workspace/process';

function writeFiles(
  root: string,
  files: Record<string, string | Buffer>,
): void {
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
}

/**
 * Thư mục fixture tạm chứa sẵn các file khai báo, sync đích danh vì mọi call
 * site là sync.
 * @returns `dir` của fixture và `cleanup` xoá đệ quy (an toàn gọi nhiều lần).
 */
export function createTempFixture(options: {
  prefix?: string;
  files: Record<string, string | Buffer>;
  baseDir?: string;
}): { dir: string; cleanup(): void } {
  const dir = mkdtempSync(
    join(options.baseDir ?? tmpdir(), options.prefix ?? 'test-utils-'),
  );
  writeFiles(dir, options.files);

  return {
    dir,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

/**
 * Repo git thật trong thư mục fixture tạm: identity và signing đặt ở local
 * config để commit fixture không phụ thuộc global config của máy chạy test
 * (máy dev có thể bật `commit.gpgsign` toàn cục mà fixture không có key).
 *
 * Mọi lệnh qua `git()` đều chạy với env đã scrub `GIT_*`: git export
 * `GIT_DIR`/`GIT_WORK_TREE` cho hooks (suite chạy dưới lefthook pre-push) và
 * giá trị đó thắng `cwd`, không scrub thì fixture ghim vào repo thật của
 * workspace thay vì repo tạm. Hook local cũng bị tắt qua `core.hooksPath`
 * trống: repo fixture không được kích hoạt hook nào của máy dev.
 * @returns `dir`, `cleanup` và `git` (stdout utf8, ném kèm stderr khi lỗi).
 */
export function createGitRepo(options: {
  prefix?: string;
  files?: Record<string, string>;
  initialCommit?: boolean;
  baseDir?: string;
  objectFormat?: 'sha1' | 'sha256';
}): { dir: string; cleanup(): void; git(args: string[]): string } {
  const dir = mkdtempSync(
    join(options.baseDir ?? tmpdir(), options.prefix ?? 'test-utils-git-'),
  );
  const git = (args: string[]): string =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      env: gitEnv(),
    });

  git([
    'init',
    '-q',
    '-b',
    'main',
    ...(options.objectFormat === undefined
      ? []
      : ['--object-format', options.objectFormat]),
  ]);
  git(['config', 'user.email', 'test-utils@example.com']);
  git(['config', 'user.name', 'test-utils']);
  git(['config', 'commit.gpgsign', 'false']);
  git(['config', 'core.hooksPath', join(dir, '.githooks-absent')]);
  writeFiles(dir, options.files ?? {});
  if (options.initialCommit) {
    git(['add', '-A']);
    git(['commit', '-q', '--allow-empty', '-m', 'chore: fixture init']);
  }

  return {
    dir,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
    git,
  };
}
