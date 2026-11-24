/**
 * Cấu trúc dữ liệu trung gian (IR) giữa parser shell và policy engine.
 *
 * Mỗi lệnh đơn sau khi parse được biểu diễn tối thiểu để policy đánh giá mà
 * không phụ thuộc shell gốc. Parser trả về một trong ba trạng thái:
 * `ok` (đã parse đầy đủ), `opaque` (có construct không phân tích được, ví dụ
 * command substitution, heredoc), hoặc `error` (syntax hỏng).
 */

/** Một cặp gán biến môi trường đứng trước lệnh (`FOO=bar git commit`). */
export interface EnvAssignment {
  name: string;
  /** Giá trị thô; có thể chứa expansion chưa resolve. */
  value: string;
}

export interface SimpleCommand {
  /** argv sau khi bóc quoting; argv[0] là tên/đường dẫn lệnh. */
  argv: string[];
  /** Gán biến env nằm trong cùng lệnh (chỉ đứng trước argv[0]). */
  envAssignments: EnvAssignment[];
}

export type ParseOutcome =
  | { status: 'ok'; commands: SimpleCommand[] }
  | { status: 'opaque'; reason: string }
  | { status: 'error'; reason: string };

export type Verdict =
  { verdict: 'allow' } | { verdict: 'block'; reason: string };

export const PROTECTED_CONFIG_KEYS = new Set([
  'core.hooksPath',
  'commit.gpgsign',
  'tag.gpgsign',
  'gpg.format',
  'user.signingkey',
]);

/**
 * Normalize argv0: bóc prefix `env`/`command`/`exec`/`nice`/`sudo`/`timeout`
 * và đường dẫn, trả tên binary cuối cùng.
 *
 * Backslash-escape trong word (`co\mm\it`) đã được parser bóc trước khi tới
 * đây, nên so sánh token là an toàn.
 * @returns Tên binary đã normalize.
 */
export function normalizeArgv0(argv: string[]): string | undefined {
  let i = 0;
  while (i < argv.length) {
    const token = argv[i] ?? '';
    if (
      token === 'env' ||
      token === 'command' ||
      token === 'exec' ||
      token === 'nice' ||
      token === 'sudo' ||
      token === 'setsid' ||
      token === 'stdbuf' ||
      token === 'flock' ||
      token === 'nohup' ||
      token === 'time'
    ) {
      i += 1;
      continue;
    }
    if (token === 'timeout') {
      // `timeout <duration> cmd`: bỏ cả duration.
      i += 2;
      continue;
    }
    break;
  }
  const first = argv[i];
  if (first === undefined) return undefined;
  return first.split('/').pop();
}

/**
 * `env` có quyền thay đổi môi trường (`env VAR=x cmd`, `env -u VAR cmd`) nên
 * mọi `env` wrapper quanh git mutation đều phải bị policy nhìn thấy toàn bộ
 * argv; helper này trả về vị trí lệnh thật sau wrapper.
 * @returns Chỉ số bắt đầu của lệnh thật sau các prefix đã biết.
 */
export function unwrapCommandPrefix(argv: string[]): number {
  let i = 0;
  while (i < argv.length) {
    const token = argv[i] ?? '';
    if (
      token === 'env' ||
      token === 'command' ||
      token === 'exec' ||
      token === 'nice' ||
      token === 'sudo' ||
      token === 'setsid' ||
      token === 'stdbuf' ||
      token === 'flock' ||
      token === 'nohup' ||
      token === 'time'
    ) {
      i += 1;
      continue;
    }
    if (token === 'timeout') {
      i += 2;
      continue;
    }
    break;
  }
  return i;
}

export function splitEnvAssignments(argv: string[]): {
  envAssignments: EnvAssignment[];
  rest: string[];
} {
  const envAssignments: EnvAssignment[] = [];
  let index = 0;
  while (index < argv.length) {
    const token = argv[index] ?? '';
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u.exec(token);
    if (!match) break;
    envAssignments.push({ name: match[1] ?? '', value: match[2] ?? '' });
    index += 1;
  }
  return { envAssignments, rest: argv.slice(index) };
}

/**
 * Chỉ số subcommand git trong argv: vị trí `git` (normalized argv0) cộng số
 * global option có tham số ngay sau nó. Chỉ mục đích duyệt, không tự whitelist
 * global option; policy vẫn tự scan toàn bộ argv.
 * @returns Vị trí và tên subcommand, hoặc `undefined` khi argv0 không phải git
 *   hoặc không tìm thấy subcommand.
 */
export function findGitSubcommand(
  argv: string[],
): { index: number; name: string } | undefined {
  const normalized = normalizeArgv0(argv);
  if (normalized !== 'git') return undefined;
  const start = unwrapCommandPrefix(argv);
  if (argv[start] !== 'git') return undefined;
  let i = start + 1;
  while (i < argv.length) {
    const token = argv[i] ?? '';
    if (token === '--') return undefined; // sau `--` không còn subcommand
    if (token.startsWith('-')) {
      // Option có giá trị tách riêng (`-C path`) bị nhảy qua để không nhầm
      // `path` thành subcommand.
      if (
        token === '-C' ||
        token === '--git-dir' ||
        token === '--work-tree' ||
        token === '--namespace' ||
        token === '--exec-path' ||
        token === '--super-prefix'
      ) {
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }
    return { index: i, name: token };
  }
  return undefined;
}
