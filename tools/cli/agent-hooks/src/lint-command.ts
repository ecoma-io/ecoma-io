import { defineCommand } from 'citty';

import { runLint } from './lint.ts';
import { readHookPayload } from './stdin.ts';
import { resolveWorkspaceRoot } from './workspace-root.ts';

/**
 * Subcommand `lint`: hook PostToolUse của agent (Claude Code, OpenCode).
 *
 * Đọc payload JSON từ stdin và ủy thác devtools CLI chạy `lint --fix` (xem
 * lint.ts) format + lint các file vừa sửa bằng cùng bộ định tuyến với
 * pre-commit của lefthook. Exit code: 0 = ok hoặc lỗi tool/formatter (không
 * chặn); 2 = còn lỗi lint không tự sửa được.
 */
export default defineCommand({
  meta: {
    name: 'lint',
    description: 'Lint files touched by an agent edit/write hook',
  },
  args: {
    root: {
      type: 'string',
      description: 'Project root (mặc định: workspace root từ Nx devkit)',
    },
  },
  run({ args }) {
    const root = args.root ?? resolveWorkspaceRoot();

    const payload = readHookPayload();
    const { exitCode } = runLint(payload, { root });

    process.exitCode = exitCode;
  },
});
