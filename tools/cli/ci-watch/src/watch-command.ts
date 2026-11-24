import { defineCommand } from 'citty';

import { fetchRunSnapshotJobs, fetchSnapshot, repoSlug } from './github.ts';
import { runOnce, runWatch, type WatchArgs, type WatchDeps } from './watch.ts';

/**
 * Subcommand `watch`: theo dõi checks CI của một PR hoặc một workflow run cho
 * tới terminal verdict.
 *
 * Target được phân loại tự động: số 9-10 chữ số (≥ 10^8) là workflow run id
 * (run-mode: CI push thẳng main/workflow_dispatch không có PR), số nhỏ hơn là
 * PR number. `--run`/`--pr` ép kiểu tường minh khi nghi ngờ. Run-mode dùng REST
 * actions API jobs thay vì statusCheckRollup; verdict CI_SUCCESS/CI_FAIL vẫn
 * giữ nguyên hợp đồng exit code.
 *
 * Mặc định là full watch (precondition → poll); `--once` lấy một snapshot.
 * Exit code là hợp đồng: 0 xanh/merged, 1 đỏ/đóng, 2 chưa kết luận, 3
 * no-checks, 4 lỗi (4 kèm hướng dẫn device-login nếu do chưa auth).
 */
export default defineCommand({
  meta: {
    name: 'watch',
    description:
      'Watch CI checks of a pull request or a workflow run with agent-readable verdicts',
  },
  args: {
    target: {
      type: 'positional',
      required: true,
      description:
        'Pull request number or workflow run id (auto-detected; use --run/--pr to force)',
    },
    run: {
      type: 'boolean',
      description: 'Force run-mode (target is a workflow run id)',
      default: false,
    },
    pr: {
      type: 'boolean',
      description: 'Force pr-mode (target is a pull request number)',
      default: false,
    },
    repo: {
      type: 'string',
      description: 'Owner/name slug (mặc định: repo hiện tại qua gh repo view)',
    },
    interval: {
      type: 'string',
      description: 'Poll interval in seconds (mặc định 20)',
      default: '20',
    },
    timeout: {
      type: 'string',
      description: 'Give up watching after this many seconds (mặc định 1800)',
      default: '1800',
    },
    'no-checks-grace': {
      type: 'string',
      description:
        'Seconds to allow for checks to register before NO_CHECKS (mặc định 120)',
      default: '120',
    },
    once: {
      type: 'boolean',
      description: 'Take a single snapshot instead of watching',
      default: false,
    },
  },
  async run({ args }) {
    // Trust boundary: --repo sai format sẽ thành GraphQL query rác; chặn sớm
    // với thông báo rõ thay vì lỗi mờ từ gh.
    if (args.repo !== undefined && !/^[^/\s]+\/[^/\s]+$/.test(args.repo)) {
      console.error(
        `CI-WATCH error: --repo must be "owner/name", got "${args.repo}"`,
      );
      process.exitCode = 4;
      return;
    }
    const target = Number(args.target);
    if (!Number.isInteger(target) || target <= 0) {
      console.error(
        `CI-WATCH error: target must be a positive integer (PR number or run id), got "${args.target}"`,
      );
      process.exitCode = 4;
      return;
    }
    // Phân loại target: cả hai đều là số; run id GitHub luôn ≥ 10^8 trong
    // thực tế; --run/--pr cho phép ép tường minh khi repo có PR số rất lớn.
    const runMode = args.run ? !args.pr : target >= 100_000_000;
    const watchArgs: WatchArgs = {
      pr: target,
      runMode,
      repo: args.repo,
      intervalSeconds: Number(args.interval),
      timeoutSeconds: Number(args.timeout),
      noChecksGraceSeconds: Number(args['no-checks-grace']),
      once: args.once,
    };
    const deps: WatchDeps = {
      fetchSnapshot: (id) =>
        watchArgs.runMode
          ? fetchRunSnapshotJobs(id, watchArgs.repo)
          : fetchSnapshot(id, watchArgs.repo),
      repoSlug: () => watchArgs.repo ?? repoSlug(),
      sleep: (ms) => delay(ms),
      now: () => Date.now(),
      print: (...lines) => {
        for (const line of lines) console.log(line);
      },
    };
    const result = args.once
      ? runOnce(watchArgs, deps)
      : await runWatch(watchArgs, deps);
    process.exitCode = result.exitCode;
  },
});

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
