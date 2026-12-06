import { tmpdir } from 'os';
import { describe, expect, it } from 'vitest';

import { ProcessError, run } from '../src/run.ts';

// Mọi case spawn `node` chính nó (`process.execPath`) chứ không gọi binary
// ngoài: suite phải hermetic, không phụ thuộc git/tar có trên PATH máy chạy.
const NODE = process.execPath;

describe('run', () => {
  it('resolves with stdout and status 0 on success', async () => {
    expect.hasAssertions();
    const result = await run([NODE, '-e', 'console.log("out")']);

    expect(result).toStrictEqual({
      status: 0,
      stdout: 'out\n',
      stderr: '',
      signal: null,
      timedOut: false,
    });
  });

  it('treats a non-zero exit as data instead of rejecting', async () => {
    expect.hasAssertions();
    const result = await run([
      NODE,
      '-e',
      'console.log("partial"); console.error("why"); process.exit(3)',
    ]);

    expect(result.status).toBe(3);
    expect(result.stdout).toBe('partial\n');
    expect(result.stderr).toBe('why\n');
    expect(result.timedOut).toBe(false);
    expect(result.spawnError).toBeUndefined();
  });

  it('resolves with spawnError and null status when the binary is missing', async () => {
    expect.hasAssertions();
    const result = await run(['/ecoma-io/no/such/binary']);

    expect(result.status).toBeNull();
    expect(result.signal).toBeNull();
    expect(result.spawnError).toBeInstanceOf(Error);
    expect((result.spawnError as { code?: string }).code).toBe('ENOENT');
  });

  it('resolves timedOut when the process is killed at the deadline', async () => {
    expect.hasAssertions();
    const result = await run([NODE, '-e', 'setInterval(() => {}, 1000)'], {
      timeoutMs: 300,
    });

    expect(result.timedOut).toBe(true);
    expect(result.signal).toBe('SIGTERM');
    expect(result.status).toBeNull();
  });

  it('rejects with ProcessError when output exceeds maxBufferBytes', async () => {
    expect.hasAssertions();
    // Resolve với stdout cụt là dữ liệu giả: reject là hợp đồng fail-closed.
    const promise = run([NODE, '-e', 'process.stdout.write("x".repeat(100))'], {
      maxBufferBytes: 8,
      encoding: 'buffer',
    });

    await expect(promise).rejects.toThrow(ProcessError);
    await expect(promise).rejects.toThrow(/maxBufferBytes \(8\)/);
  });

  it('returns stdout as Buffer with encoding buffer', async () => {
    expect.hasAssertions();
    const result = await run([NODE, '-e', 'process.stdout.write("abc")'], {
      encoding: 'buffer',
    });

    expect(Buffer.isBuffer(result.stdout)).toBe(true);
    expect((result.stdout as Buffer).equals(Buffer.from('abc'))).toBe(true);
    // stderr vẫn là string dù encoding là buffer, hợp đồng của RunResult.
    expect(result.stderr).toBe('');
  });

  it('feeds stdin input and closes it', async () => {
    expect.hasAssertions();
    const result = await run(
      [NODE, '-e', 'process.stdin.pipe(process.stdout)'],
      { input: 'echoed-by-stdin' },
    );

    expect(result.stdout).toBe('echoed-by-stdin');
  });

  it('keeps the spawn stdin alive when input is omitted', async () => {
    expect.hasAssertions();
    // Không truyền input: tiến trình đọc stdin không được ghi vào thì kết thúc
    // ở stdout, chứng minh `run` không đụng stdin khi input bỏ trống.
    const result = await run([NODE, '-e', 'console.log("no-stdin")']);

    expect(result.stdout).toBe('no-stdin\n');
  });

  it('runs in cwd when given', async () => {
    expect.hasAssertions();
    const cwd = tmpdir();
    const result = await run([NODE, '-e', 'console.log(process.cwd())'], {
      cwd,
    });

    expect(result.stdout).toBe(`${cwd}\n`);
  });
});
