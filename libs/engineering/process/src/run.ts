import { execFile } from 'node:child_process';
import type { ExecFileException } from 'node:child_process';

export interface RunOptions {
  /** Thư mục làm việc của tiến trình; bỏ trống thì kế thừa tiến trình gọi. */
  cwd?: string;
  /**
   * Env của tiến trình; bỏ trống thì kế thừa. Đang spawn git? Truyền
   * `gitEnv()` vì git export `GIT_DIR`... cho hooks và giá trị đó thắng `cwd`.
   */
  env?: NodeJS.ProcessEnv;
  /** Ngưỡng hết giờ: tiến trình nhận SIGTERM và result có `timedOut: true`. */
  timeoutMs?: number;
  /**
   * Trần tích lũy stdout/stderr. Vượt trần là reject `ProcessError`, không bao
   * giờ resolve: dữ liệu cụt trông vẫn giống dữ liệu thật, nên phải fail
   * closed thay vì đưa caller một nửa output.
   */
  maxBufferBytes?: number;
  /** Nội dung ghi vào stdin rồi đóng; bỏ trống thì không có gì được ghi. */
  input?: string | Buffer;
  /** Encoding của stdout; mặc định `'utf8'`, `'buffer'` để cắt theo byte. */
  encoding?: 'utf8' | 'buffer';
}

/** Kết quả một tiến trình đã chạy; exit code là dữ liệu, không phải lỗi. */
export interface RunResult {
  /** Exit code; `null` khi tiến trình chết bởi signal hoặc không spawn được. */
  status: number | null;
  stdout: string | Buffer;
  stderr: string;
  signal: NodeJS.Signals | null;
  /** `true` khi tiến trình bị SIGTERM vì vượt `timeoutMs`. */
  timedOut: boolean;
  /**
   * Có mặt khi tiến trình không spawn được (ENOENT, EACCES...). Lỗi này khác
   * exit code khác 0: caller kiểm exit code như một hợp đồng, còn binary
   * không chạy nổi thì không có exit code nào để kiểm.
   */
  spawnError?: Error;
}

/** `RunResult` của encoding `'buffer'`: stdout chắc chắn là Buffer để cắt byte. */
export interface RunResultWithBuffer extends RunResult {
  stdout: Buffer;
}

/** `RunResult` của encoding `'utf8'` (mặc định): stdout chắc chắn là string. */
export interface RunResultWithText extends RunResult {
  stdout: string;
}

/**
 * Lỗi runtime mà `run` không thể trả về dữ liệu tin được (buffer tràn).
 *
 * `run` không bao giờ throw cho kết quả của tiến trình, chỉ throw class này.
 */
export class ProcessError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ProcessError';
  }
}

export function run(
  argv: string[],
  options: RunOptions & { encoding: 'buffer' },
): Promise<RunResultWithBuffer>;
/**
 * Chạy một tiến trình bằng argv array trên `execFile`, không shell và không
 * interpolation, output không bị cắt ngầm.
 *
 * Không bao giờ throw cho kết quả của tiến trình: exit khác 0 resolve bình
 * thường (exit code là dữ liệu), hết giờ resolve `timedOut: true`, binary
 * không tồn tại resolve kèm `spawnError`. Trường hợp duy nhất reject là buffer
 * tràn, qua `ProcessError`.
 * @returns Promise resolve với `RunResult` khi tiến trình kết thúc.
 */
export function run(
  argv: string[],
  options?: RunOptions,
): Promise<RunResultWithText>;
export function run(
  argv: string[],
  options: RunOptions = {},
): Promise<RunResult> {
  const [file, ...args] = argv;

  if (file === undefined) {
    throw new TypeError('run expects a non-empty argv');
  }

  return new Promise((resolve, reject) => {
    const child = execFile(
      file,
      args,
      {
        cwd: options.cwd,
        env: options.env,
        timeout: options.timeoutMs,
        maxBuffer: options.maxBufferBytes,
        encoding: options.encoding ?? 'utf8',
      },
      (
        error: ExecFileException | null,
        stdout: string | Buffer,
        stderr: string | Buffer,
      ) => {
        if (error !== null && isMaxBufferError(error)) {
          reject(
            new ProcessError(
              `Output exceeded maxBufferBytes (${options.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES}): ${file} ${args.join(' ')}`,
              { cause: error },
            ),
          );

          return;
        }

        // Exit code là number, errno của spawn là string: code chuỗi nghĩa là
        // tiến trình chưa chạy nổi (ENOENT...), không có exit code để đọc.
        if (error !== null && typeof error.code === 'string') {
          resolve({
            status: null,
            stdout,
            stderr: asText(stderr),
            signal: null,
            timedOut: false,
            spawnError: error,
          });

          return;
        }

        resolve({
          status:
            typeof error?.code === 'number'
              ? error.code
              : error === null
                ? 0
                : null,
          stdout,
          stderr: asText(stderr),
          signal: error?.signal ?? null,
          timedOut: error?.killed === true,
        });
      },
    );

    if (options.input !== undefined) {
      // Tiến trình chết trước khi đọc stdin → write gây EPIPE: error event
      // không có listener sẽ crash CLI, trong khi spawnError/exit code đã
      // phản ánh lỗi thật rồi.
      child.stdin?.on('error', () => {
        /* Empty */
      });
      child.stdin?.end(options.input);
    }
  });
}

/** Mặc định 1 MiB của `execFile`; dùng cho message của `ProcessError`. */
const DEFAULT_MAX_BUFFER_BYTES = 1024 * 1024;

/**
 * Trần buffer phải phân loại trước spawn error vì cả hai đều mang `code`
 * chuỗi. ENOBUFS là code của Node cũ; Node mới đặt
 * `ERR_CHILD_PROCESS_STDIO_MAXBUFFER`.
 * @returns `true` khi lỗi là do vượt trần buffer.
 */
function isMaxBufferError(error: ExecFileException): boolean {
  return (
    error.code === 'ENOBUFS' ||
    error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
  );
}

/**
 * Encoding `'buffer'` trả cả stderr là Buffer, còn hợp đồng `RunResult` cam
 * kết stderr luôn là string.
 * @returns Nội dung stderr dạng string.
 */
function asText(value: string | Buffer): string {
  return typeof value === 'string' ? value : value.toString('utf8');
}
