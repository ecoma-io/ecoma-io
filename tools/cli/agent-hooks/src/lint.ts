/**
 * Hook lint PostToolUse: ủy thác toàn bộ định tuyến + thực thi cho devtools
 * CLI (`go run ./tools/cli/devtools lint --fix`), nguồn sự thật duy nhất về
 * ranh giới format/lint nằm trong lint-format.json ở workspace root — hook
 * này không giữ bảng glob riêng nữa.
 *
 * Nguyên tắc xử lý lỗi (giữ chính sách cũ của hook):
 * - Run `files-failed` (còn lỗi lint/tool không tự sửa được, gồm cả SQL thiếu
 *   dialect suffix): chặn agent với exit 2.
 * - Run `tool-error` / `formatter-failed` (binary thiếu, tool crash, formatter
 *   parse-fail): chỉ report, không chặn — file parse-fail đã bị linter cùng
 *   pipeline chặn ở dạng files-failed.
 * - Bản thân devtools hỏng (không spawn được, thoát non-zero không có JSON):
 *   report và không chặn, cùng chính sách fail-open khi tool lỗi ngày trước.
 */

import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

import { extractHookFiles, type HookPayload } from './payload.ts';

export interface LintResult {
  /** Exit code cho hook: 0 = không chặn, 2 = còn lỗi lint cho agent sửa. */
  exitCode: 0 | 2;
}

export interface RunLintOptions {
  /** Thư mục gốc project; paths ngoài thư mục này bị bỏ qua. */
  root: string;
  env?: NodeJS.ProcessEnv;
  runToolFn?: (
    argv: string[],
    options: { cwd: string; env: NodeJS.ProcessEnv },
  ) => { status: number | null; stdout: string; stderr: string };
}

interface DevtoolsRunJson {
  class?: string;
  tool?: string;
  status?: string;
  exit?: number;
  output?: string;
}

interface DevtoolsResultJson {
  runs?: DevtoolsRunJson[];
}

export function runLint(
  payload: HookPayload,
  options: RunLintOptions & { report?: (message: string) => void },
): LintResult {
  const root = resolve(options.root);
  const env = options.env ?? process.env;
  const report =
    options.report ??
    ((message: string) => process.stderr.write(`${message}\n`));
  // stdout và stderr phải bắt riêng: stdout mang JSON kết quả, stderr mang log
  // của tool; gộp một buffer thì JSON parse luôn fail.
  const runToolFn =
    options.runToolFn ??
    ((
      argv: string[],
      spawnOptions: { cwd: string; env: NodeJS.ProcessEnv },
    ) => {
      const [command, ...args] = argv;
      if (command === undefined) {
        return { status: -1, stdout: '', stderr: '' };
      }
      const result = spawnSync(command, args, {
        ...spawnOptions,
        encoding: 'utf-8',
      });
      return {
        status: result.status,
        stdout: typeof result.stdout === 'string' ? result.stdout : '',
        stderr: typeof result.stderr === 'string' ? result.stderr : '',
      };
    });

  const files = extractHookFiles(payload, root);
  if (files.length === 0) return { exitCode: 0 };

  const argv = [
    'go',
    'run',
    './tools/cli/devtools',
    'lint',
    '--fix',
    '--root',
    root,
    '--result',
    'json',
    ...files,
  ];
  const result = runToolFn(argv, { cwd: root, env });

  const parsed = parseResultJson(result.stdout);
  if (parsed === null) {
    // devtools không chạy tới nổi (manifest lỗi, go thiếu, crash): cùng chính
    // sách fail-open của tool-error ngày trước.
    report(
      `[devtools] lint pipeline failed (exit ${result.status ?? 'signal'}):\n${
        result.stderr || result.stdout
      }`,
    );
    return { exitCode: 0 };
  }

  let exitCode: LintResult['exitCode'] = 0;
  for (const run of parsed.runs ?? []) {
    if (run.status === 'ok' || run.status === undefined) continue;
    report(
      `[devtools] ${run.tool ?? 'unknown'} (${run.class ?? 'unknown'}) ${
        run.status
      } exit=${run.exit ?? 0}:\n${run.output ?? ''}`,
    );
    if (run.status === 'files-failed') exitCode = 2;
  }
  return { exitCode };
}

function parseResultJson(stdout: string): DevtoolsResultJson | null {
  try {
    const value: unknown = JSON.parse(stdout);
    if (value === null || typeof value !== 'object') return null;
    return value;
  } catch {
    return null;
  }
}
