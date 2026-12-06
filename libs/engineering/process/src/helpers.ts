import type { Stats } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { resolve } from 'node:path';

/**
 * Env scrub `GIT_*` cho git spawn.
 *
 * Git export `GIT_DIR`/`GIT_WORK_TREE`/`GIT_INDEX_FILE`/`GIT_COMMON_DIR` cho
 * hooks (suite chạy dưới lefthook pre-push), và giá trị đó trỏ vào repo của
 * workspace thay vì repo mà `cwd`/`-C` chỉ tới, mà `GIT_DIR` thắng `cwd`. Không
 * scrub thì lệnh git của fixture đè lên repo thật của workspace.
 *
 * Lọc theo prefix `GIT_` thay vì liệt kê từng biến: cùng họ "thắng `cwd`/config"
 * còn có `GIT_OBJECT_DIRECTORY`, `GIT_ALTERNATE_OBJECT_DIRECTORIES`,
 * `GIT_CONFIG_GLOBAL`/`GIT_CONFIG_SYSTEM`/`GIT_CONFIG_COUNT`,
 * `GIT_CEILING_DIRECTORIES`, `GIT_NAMESPACE`...: danh sách cập nhật tay dễ
 * lọt sót khi git thêm biến mới.
 *
 * Scrub là opt-in: caller phải truyền `gitEnv()` vào `run({ env })` một cách
 * tường minh, vì một số lệnh git lại *cần* env kế thừa (vd `git ls-files` đọc
 * config của repo hiện hành).
 * @returns Bản sao env không còn biến nào bắt đầu bằng `GIT_`.
 */
export function gitEnv(
  env: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([key]) => !key.startsWith('GIT_')),
  );
}

/**
 * Message của một `unknown` catch, không depend trên nó có phải Error hay không
 * (spawn/fs throw ErrnoException, fetch throw TypeError, caller throw string).
 * @returns `error.message` khi là Error, còn không thì `String(error)`.
 */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * `error` có mang đúng `code` hay không (exit code của tiến trình, hoặc errno).
 * @returns `true` khi `error` là object có `code` bằng giá trị cần tìm.
 */
export function hasCode(error: unknown, code: number | string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === code
  );
}

/**
 * `lstat` trả `null` khi path không tồn tại; mọi lỗi khác (vd `EACCES`) được ném
 * tiếp, vì nuốt chúng thành "không tồn tại" sẽ biến một lỗi quyền thành một lần
 * kiểm tra im lặng.
 *
 * Dùng `lstat` chứ không phải `stat` ở mọi chỗ: một symlink phải được nhìn thấy
 * là symlink để bị từ chối hoặc thay thế, chứ không phải để đi theo nó rồi ghi
 * xuyên qua.
 * @returns `Stats` của path, hoặc `null` khi path không tồn tại.
 */
export async function lstatOrNull(path: string): Promise<Stats | null> {
  try {
    return await lstat(path);
  } catch (error) {
    if (hasCode(error, 'ENOENT')) {
      return null;
    }

    throw error;
  }
}

/**
 * Đi lên `levels` cấp từ thư mục của file gọi để lấy gốc repository.
 *
 * Thay cho idiom `const ROOT_DIR = resolve(import.meta.dirname, '../../../..')`
 * mà mỗi CLI tự copy. `callerDir` là tham số bắt buộc vì `import.meta.dirname`
 * bên trong* lib này trỏ vào `libs/engineering/process`, nên mỗi caller phải tự
 * cung cấp dirname của chính nó, nên số cấp đi lên nằm ngay cạnh file, lệch một
 * cấp là thấy ngay khi đọc.
 * @returns Đường dẫn tuyệt đối của thư mục gốc suy ra.
 */
export function rootFrom(callerDir: string, levels: number): string {
  return resolve(callerDir, '../'.repeat(levels));
}
