import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { ROOT_DIR, runCommand } from './utils.js';

// Mock bằng đúng specifier mà utils.ts import, để cả hai resolve về cùng một
// Module id thay vì resolve lẫn nhau qua normalization của Vitest.
vi.mock(import('node:child_process'), () => ({
  // Không generic hoá mock: chữ ký phẳng của vi.fn không thỏa nổi bốn overload
  // gốc (hai kiểu trả về khác nhau), để vi.fn() tự suy còn assert qua `vi.mocked`.
  execSync: vi.fn(),
}));

const execSyncMock = vi.mocked(execSync);

describe('ROOT_DIR', () => {
  it('points at the directory holding tools/cli/prepare-repo', () => {
    expect.hasAssertions();
    // Canh chừng lần nhảy `../../..`: lệch đúng một cấp sẽ rơi vào tools/, vốn vẫn
    // Tồn tại và sẽ âm thầm khiến mọi command chạy sai chỗ.
    expect(existsSync(join(ROOT_DIR, 'tools/cli/prepare-repo'))).toBe(true);
  });

  it('is absolute, so callers never depend on the current directory', () => {
    expect.hasAssertions();
    expect(ROOT_DIR).toBe(resolve(ROOT_DIR));
  });
});

describe('runCommand', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>,
    exitSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    execSyncMock.mockReset();
    execSyncMock.mockReturnValue('');
    errorSpy = vi.spyOn(console, 'error').mockReturnValue(undefined);
    exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
      /* Empty */
    }) as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runs in the repository root, not the caller directory', () => {
    expect.hasAssertions();
    runCommand('pnpm exec lefthook install');

    expect(execSyncMock).toHaveBeenCalledWith('pnpm exec lefthook install', {
      cwd: ROOT_DIR,
      stdio: 'inherit',
    });
  });

  it('passes caller options through', () => {
    expect.hasAssertions();
    runCommand('lefthook install', { stdio: 'ignore' });

    expect(execSyncMock).toHaveBeenCalledWith('lefthook install', {
      cwd: ROOT_DIR,
      stdio: 'ignore',
    });
  });

  it('stays quiet and keeps going when the command succeeds', () => {
    expect.hasAssertions();
    runCommand('ok');

    expect(exitSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });
});

describe('runCommand failure handling', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>,
    exitSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    execSyncMock.mockReset();
    execSyncMock.mockImplementation(() => {
      throw new Error('boom');
    });
    errorSpy = vi.spyOn(console, 'error').mockReturnValue(undefined);
    exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
      /* Empty */
    }) as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports the failing command and exits non-zero', () => {
    expect.hasAssertions();
    runCommand('pnpm exec lefthook install');

    expect(errorSpy).toHaveBeenCalledWith(
      'Command failed: pnpm exec lefthook install',
    );
    expect(exitSpy).toHaveBeenCalledWith(1);
  });
});
