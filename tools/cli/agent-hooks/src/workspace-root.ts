/**
 * Resolve workspace root bằng devkit của Nx thay vì biến môi trường
 * (OPENCODE_PROJECT_DIR / CLAUDE_PROJECT_DIR): devkit tự walk-up từ cwd để
 * tìm nx.json. Nếu cwd nằm ngoài workspace, devkit trả về cwd; hook lint
 * khi đó lọc hết file (no-op, không block); git-guard không phụ thuộc root.
 */

import { workspaceRoot } from '@nx/devkit';
import { resolve } from 'node:path';

export function resolveWorkspaceRoot(): string {
  return resolve(workspaceRoot);
}
