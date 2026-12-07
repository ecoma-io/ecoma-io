import isCI from 'is-ci';

import { defineCommand } from 'citty';
import { runCommand } from './utils.ts';
import { syncAgentConfig } from './sync-agent-config.ts';

export default defineCommand({
  meta: {
    description:
      'Repository preparation: installs Git hooks (lefthook), pinned toolchain binaries and JSON Schemas (via toolchain-manager), and synchronizes skills and subagent definitions from `.agents/` to `.claude/` and `.opencode/`.',
    name: 'repo-prepare',
  },
  async run() {
    // Tool binaries luôn cần: nx lint quét Dockerfile qua hadolint, ở cả dev lẫn
    // CI. Cài đặt được ủy quyền cho toolchain-manager (manifest toolchain.yaml
    // là nguồn sự thật phiên bản duy nhất). Còn git hooks và agent config chỉ
    // có ý nghĩa ở môi trường dev.
    type Task = () => void | Promise<void>;
    const tasks: Record<string, Task> = {
      'install pinned toolchain binaries': () => {
        runCommand('pnpm exec tsx tools/cli/toolchain-manager install', {
          stdio: 'inherit',
        });
      },
      // `.schemas/` bị gitignore (sinh từ cache chung) nên cần sync ở cả CI;
      // lỗi mạng → exit 1, đúng ý thiết kế của sync-schemas.
      'sync pinned JSON schemas': () => {
        runCommand('pnpm exec tsx tools/cli/toolchain-manager sync-schemas', {
          stdio: 'inherit',
        });
      },
      ...((isCI
        ? {}
        : {
            'install git hooks (lefthook)': () => {
              runCommand('pnpm exec lefthook install');
            },
            'sync agent configuration': () => syncAgentConfig(),
          }) as Record<string, Task>),
    };

    const overallStart = Date.now();
    // Chạy tuần tự: runCommand dùng execSync chặn event loop và các lệnh dùng chung nx daemon/lockfile, không an toàn để song song hóa.
    const summaries: string[] = [];
    for (const [label, task] of Object.entries(tasks)) {
      const started = Date.now();
      await task();
      summaries.push(
        `  ✔ ${label} (${((Date.now() - started) / 1000).toFixed(1)}s)`,
      );
    }

    runCommand('nx run-many -t prepare');

    console.log(
      `Repository ready in ${((Date.now() - overallStart) / 1000).toFixed(1)}s`,
    );
    for (const line of summaries) {
      console.log(line);
    }
  },
});
