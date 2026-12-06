import { execSync } from 'node:child_process';
import type { ExecSyncOptions } from 'node:child_process';

import { rootFrom } from '@workspace/process';

/**
 * Thư mục gốc của repository, suy ra từ vị trí của file này.
 *
 * Tính toán thay vì đọc từ thư mục tiến trình, để mọi command luôn chạy từ cùng
 * một nơi dù `pnpm dx` được gọi từ đâu. `src/` nằm sâu hơn package ba cấp (project nằm ở
 * `<root>/tools/cli/*`).
 */
export const ROOT_DIR = rootFrom(import.meta.dirname, 4);

/**
 * Chạy một lệnh shell trong thư mục gốc repository, stream output của nó.
 *
 * Exit code khác 0 sẽ kết thúc tiến trình: các lệnh này là các bước thiết lập,
 * nên đi tiếp sau một lỗi sẽ khiến repository chỉ chuẩn bị được một nửa, mà
 * không có manh mối bước nào đã hỏng.
 *
 * Cố ý không nằm ở `@workspace/process`: helper này stream output và exit ngay
 * khi lỗi, hợp đồng mà lib không có.
 */
export function runCommand(command: string, options?: ExecSyncOptions): void {
  try {
    execSync(command, { cwd: ROOT_DIR, stdio: 'inherit', ...options });
  } catch {
    console.error(`Command failed: ${command}`);
    process.exit(1);
  }
}
