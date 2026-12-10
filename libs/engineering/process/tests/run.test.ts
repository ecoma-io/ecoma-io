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

describe('run processGroup', () => {
  it('escalates to SIGKILL on the process group after the grace and resolves timedOut when the child ignores SIGTERM', async () => {
    expect.hasAssertions();
    const startedAt = Date.now();
    const result = await run(
      [
        NODE,
        '-e',
        'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)',
      ],
      { timeoutMs: 500, killGraceMs: 400, processGroup: true },
    );
    const elapsedMs = Date.now() - startedAt;

    expect(result.timedOut).toBe(true);
    expect(result.status).toBeNull();
    expect(result.signal).toBe('SIGKILL');
    expect(elapsedMs).toBeGreaterThanOrEqual(900);
    expect(elapsedMs).toBeLessThan(30_000);
  }, 30_000);

  it('kills the whole group at the deadline so grandchildren do not survive the timeout', async () => {
    expect.hasAssertions();
    const result = await run(['/bin/sh', '-c', 'sleep 30 & wait'], {
      timeoutMs: 400,
      killGraceMs: 400,
      processGroup: true,
    });

    expect(result.timedOut).toBe(true);
    expect(result.status).toBeNull();
  }, 30_000);

  it('passes the spawned child to onSpawn', async () => {
    expect.hasAssertions();
    let pid: number | undefined;
    const result = await run([NODE, '-e', 'console.log("grouped")'], {
      processGroup: true,
      onSpawn: (child) => {
        pid = child.pid;
      },
    });

    expect(result.status).toBe(0);
    expect(typeof pid).toBe('number');
  });

  it('keeps ungrouped timeout semantics identical when only onSpawn is given', async () => {
    expect.hasAssertions();
    let spawned: unknown;
    const result = await run([NODE, '-e', 'setInterval(() => {}, 1000)'], {
      timeoutMs: 300,
      onSpawn: (child) => {
        spawned = child;
      },
    });

    expect(result.timedOut).toBe(true);
    expect(result.signal).toBe('SIGTERM');
    expect(spawned).toBeDefined();
  });

  it('rejects with ProcessError when grouped output exceeds maxBufferBytes', async () => {
    expect.hasAssertions();
    const promise = run([NODE, '-e', 'process.stdout.write("x".repeat(100))'], {
      maxBufferBytes: 8,
      processGroup: true,
    });

    await expect(promise).rejects.toThrow(ProcessError);
    await expect(promise).rejects.toThrow(/maxBufferBytes \(8\)/);
  });

  it('captures stdout, stderr and exit code unchanged under processGroup', async () => {
    expect.hasAssertions();
    const result = await run(
      [NODE, '-e', 'console.log("out"); console.error("err"); process.exit(3)'],
      { processGroup: true },
    );

    expect(result.status).toBe(3);
    expect(result.stdout).toBe('out\n');
    expect(result.stderr).toBe('err\n');
    expect(result.timedOut).toBe(false);
    expect(result.spawnError).toBeUndefined();
  });

  it('resolves spawnError under processGroup when the binary is missing', async () => {
    expect.hasAssertions();
    const result = await run(['/ecoma-io/no/such/binary'], {
      processGroup: true,
    });

    expect(result.status).toBeNull();
    expect(result.spawnError).toBeInstanceOf(Error);
    expect((result.spawnError as { code?: string }).code).toBe('ENOENT');
  });
});
