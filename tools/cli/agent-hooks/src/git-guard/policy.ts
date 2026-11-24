/**
 * Policy engine cho git-guard: đánh giá danh sách lệnh đã parse theo chính sách
 * git mutation enforcement (xem docs/git-mutation-enforcement-plan.md).
 *
 * Thuần logic, không I/O: toàn bộ decision có thể unit-test trên IR.
 * Quy tắc tổng quát: nghi ngờ ⇒ block (fail-closed).
 */

import {
  PROTECTED_CONFIG_KEYS,
  findGitSubcommand,
  normalizeArgv0,
  splitEnvAssignments,
  type SimpleCommand,
  type Verdict,
} from './ir.ts';

const MUTATION_SUBCOMMANDS = new Set(['commit', 'push']);

/**
 * Wrapper không đổi ngữ nghĩa thực thi, được phép đứng trước git mutation.
 * Wrapper nhận tham số riêng (`timeout 30`, `flock <file>`, `stdbuf -o0`,
 * `nice -n 5`) làm argv thật bắt đầu sau tham số đó mà policy không phân tích
 * được, nên thuộc nhóm block qua `evaluateCommand`.
 */
const INERT_WRAPPERS = new Set([
  'env',
  'command',
  'exec',
  'nohup',
  'setsid',
  'time',
]);

/**
 * Ký tự mà shell diễn giải khác với text parser giữ lại: backslash-escape
 * (`\git`, `co\mm\it`; bash collapse trước khi exec) và control char trừ
 * newline/tab (`\r` dính vào token dính lệnh, NUL...). Newline/tab trong argv
 * đến từ quoted message hợp lệ, bash giữ nguyên như parser.
 * eslint-disable no-control-regex: mục đích của check này là bắt control char.
 */
// eslint-disable-next-line no-control-regex -- bắt control char là mục đích
const UNSAFE_TOKEN_CHARS = /[\\\u0000-\u0009\u000b-\u001f\u007f]/u;

const NO_VERIFY_FLAGS = new Set(['--no-verify', '-n']);

const REPO_REDIRECT_GLOBAL_FLAGS = new Set([
  '--git-dir',
  '--work-tree',
  '--super-prefix',
]);

const GLOBAL_FLAGS_WITH_VALUE = new Set([
  '-C',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--exec-path',
  '--super-prefix',
]);

const CONFIG_READ_FLAGS = new Set([
  '--get',
  '--get-all',
  '--get-regexp',
  '--list',
  '-l',
  '--get-urlmatch',
]);

function evaluateCommand(command: SimpleCommand): Verdict | undefined {
  const { envAssignments: argvLevel, rest } = splitEnvAssignments(command.argv);
  const argv = rest;

  // Token chứa ký tự không tin được: backslash (bash collapse escape trước khi
  // exec, parser giữ text thô nên argv có thể khác shell chạy thật) và control
  // char (`\r` dính vào token, \0...). Fail-closed, chỉ với token nào chứa ký
  // tự đó; message quoted có `\n` đã được parser bóc, không rơi vào đây.
  const hasUnsafeToken = argv.some((t) => UNSAFE_TOKEN_CHARS.test(t));
  if (hasUnsafeToken) {
    return {
      verdict: 'block',
      reason:
        'argv contains backslash escapes or control characters that bash may interpret differently (fail closed)',
    };
  }

  const argv0 = normalizeArgv0(argv) ?? argv[0];

  // Wrapper đổi ngữ cảnh thực thi khi mục tiêu là git mutation: `sudo`,
  // `xargs`, `timeout`, `flock`... nhận tham số riêng hoặc lấy lệnh từ stdin.
  // Wrapper inert (env/command/exec/nohup/setsid/time) đã được normalize bóc.
  const rawArgv0 = argv[0] ?? '';
  const stripped = rawArgv0.split('/').pop();
  if (
    stripped !== undefined &&
    stripped !== 'git' &&
    !INERT_WRAPPERS.has(stripped) &&
    command.argv.some((t) => /(^|\/)git$/.test(t)) &&
    /\b(commit|push)\b/.test(command.argv.join(' '))
  ) {
    return {
      verdict: 'block',
      reason: `Running git through ${stripped} is not allowed; run git directly`,
    };
  }

  const envAssignments = [...command.envAssignments, ...argvLevel];

  // `env VAR=x git push`: argv bắt đầu bằng `env` nên splitEnvAssignments
  // không thấy assignment, phải scan token giữa `env` và lệnh git.
  if (argv0 !== 'git' && rawArgv0 === 'env') {
    const gitIdx = command.argv.findIndex((t, i) => i > 0 && t === 'git');
    if (gitIdx > 1) {
      const overrides = command.argv
        .slice(1, gitIdx)
        .filter((t) => /^[A-Za-z_][A-Za-z0-9_]*=/u.test(t));
      if (overrides.length > 0) {
        return {
          verdict: 'block',
          reason: `env with variable overrides around git is not allowed (found: ${overrides.join(' ')})`,
        };
      }
    }
  }

  // Env assignment trước git mutation (PATH= đổi binary resolve, GIT_* đổi
  // hành vi git) nên chặn. Bao gồm cả `env VAR=x git push` (splitEnvAssignments
  // tách được vì argv sau bóc wrapper vẫn có dạng VAR=x ...).
  if (envAssignments.length > 0 && argv0 === 'git') {
    return {
      verdict: 'block',
      reason: `Environment variable assignment before git is not allowed (found: ${envAssignments.map((a) => a.name).join(', ')})`,
    };
  }

  if (
    argv0 !== undefined &&
    (argv0 === 'eval' ||
      argv0 === 'bash' ||
      argv0 === 'sh' ||
      argv0 === 'zsh' ||
      argv0 === 'pwsh' ||
      argv0 === 'powershell' ||
      argv0 === 'xargs')
  ) {
    const text = command.argv.join(' ');
    if (/\bgit\b/.test(text) && /\b(commit|push)\b/.test(text)) {
      return {
        verdict: 'block',
        reason: `Dynamic execution via ${argv0} containing a git mutation is not allowed; run git directly`,
      };
    }
  }

  if (argv0 === undefined || argv0 !== 'git') return undefined;

  const git = findGitSubcommand(argv);
  if (!git) {
    // `git` mà không subcommand rõ ràng (chỉ global options / chỉ `--`): không
    // phải mutation nên bỏ qua.
    return undefined;
  }
  const sub = git.name;
  const args = argv.slice(git.index + 1);

  const preSub = argv.slice(1, git.index);
  if (
    preSub.includes('-c') ||
    preSub.some((t) => t.startsWith('--config-env'))
  ) {
    const flag = preSub.find((t) => t === '-c' || t.startsWith('--config-env'));
    return {
      verdict: 'block',
      reason: `${flag} overrides git configuration and is not allowed`,
    };
  }

  // Config guard: deny write vào key bảo vệ; allow read. Chỉ kích hoạt khi
  // target là commit/push mutation; các lệnh git khác không thuộc policy.
  if (sub === 'config') {
    const isRead =
      args.some((a) => CONFIG_READ_FLAGS.has(a)) || args.length <= 1;
    if (!isRead) {
      const key = args.find(
        (a) =>
          PROTECTED_CONFIG_KEYS.has(a) ||
          // form `key=value` hoặc `key value` ở vị trí đầu sau flags
          [...PROTECTED_CONFIG_KEYS].some((k) => a.startsWith(`${k}=`)),
      );
      if (key !== undefined || writesProtectedKey(args)) {
        return {
          verdict: 'block',
          reason: `Writing protected git config (${key ?? 'protected key'}) is not allowed`,
        };
      }
    }
    return undefined;
  }

  const isMutation = MUTATION_SUBCOMMANDS.has(sub);

  if (isMutation) {
    for (let i = 1; i < git.index; i += 1) {
      const token = argv[i] ?? '';
      if (REPO_REDIRECT_GLOBAL_FLAGS.has(token)) {
        return {
          verdict: 'block',
          reason: `git global option ${token} is not allowed with ${sub}`,
        };
      }
    }
    for (const token of argv) {
      if (NO_VERIFY_FLAGS.has(token)) {
        const onPush = sub === 'push' && token === '-n';
        if (!onPush) {
          return {
            verdict: 'block',
            reason: `${token === '-n' ? '-n' : '--no-verify'} bypasses verification hooks and is not allowed`,
          };
        }
      }
      if (token === '-c' || token.startsWith('--config-env')) {
        return {
          verdict: 'block',
          reason: `${token} overrides git configuration and is not allowed`,
        };
      }
    }
  }

  return undefined;
}

function writesProtectedKey(args: string[]): boolean {
  let sawFlagExpectingKey = false;
  for (const token of args) {
    if (token.startsWith('-')) {
      sawFlagExpectingKey =
        token === '--add' ||
        token === '--unset' ||
        token === '--unset-all' ||
        token === '--replace-all';
      continue;
    }
    if (PROTECTED_CONFIG_KEYS.has(token)) return true;
    if (sawFlagExpectingKey) return PROTECTED_CONFIG_KEYS.has(token);
    sawFlagExpectingKey = false;
  }
  return false;
}

/**
 * Chính sách isolation: input chứa `git commit`/`git push` (hoặc subcommand
 * tạo commit) phải là ĐÚNG MỘT lệnh; mọi lệnh khác cùng xuất hiện ⇒ block.
 * @returns Verdict tổng cho payload.
 */
export function evaluateCommands(commands: SimpleCommand[]): Verdict {
  const mutationCount = commands.filter((c) => {
    const { rest } = splitEnvAssignments(c.argv);
    const git = findGitSubcommand(rest);
    return git !== undefined && MUTATION_SUBCOMMANDS.has(git.name);
  }).length;

  if (mutationCount > 1) {
    return {
      verdict: 'block',
      reason: `Multiple git mutation operations in one command (${mutationCount}); run each as a separate command`,
    };
  }

  const isMutationInput = mutationCount === 1;

  if (isMutationInput && commands.length > 1) {
    return {
      verdict: 'block',
      reason:
        'git commit/push must be run as a standalone command; combining it with other commands is not allowed',
    };
  }

  for (const command of commands) {
    const verdict = evaluateCommand(command);
    if (verdict) return verdict;
  }

  return { verdict: 'allow' };
}

export { GLOBAL_FLAGS_WITH_VALUE };
