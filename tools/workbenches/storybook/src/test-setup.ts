import { afterEach, beforeEach, expect } from 'vitest';

/*
 * Runtime-noise guard cho browser tests: mọi story chạy trong Chromium đều
 * fail nếu phát sinh console.error, page error hoặc unhandled rejection;
 * lỗi ẩn không được phép ra test xanh. Đăng ký trong `test.setupFiles` của
 * vitest.config.mts nên áp cho toàn bộ stories mà không cần từng story tự
 * khai. Không bắt `console.warn` (noise kỳ thứ ba cao; Vue warning quan trọng
 * nhất, hydration mismatch, đã có unit test riêng ở ui-ecoma-logo).
 */
const issues: string[] = [];
let consoleError: typeof console.error;
let onError: (event: ErrorEvent) => void;
let onRejection: (event: PromiseRejectionEvent) => void;

beforeEach(() => {
  issues.length = 0;
  consoleError = console.error;
  console.error = (...args: unknown[]) => {
    issues.push(`console.error: ${args.map(String).join(' ')}`);
    consoleError(...args);
  };
  onError = (event: ErrorEvent) => {
    issues.push(`pageerror: ${event.message}`);
  };
  onRejection = (event: PromiseRejectionEvent) => {
    issues.push(`unhandledrejection: ${String(event.reason)}`);
  };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);

  return () => {
    console.error = consoleError;
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
});

afterEach(async () => {
  expect(issues, `story emitted runtime errors:\n${issues.join('\n')}`).toEqual(
    [],
  );
  // Reset media emulation CDP: story chết vì timeout không kịp chạy finally
  // của mình; nếu không, prefers-reduced-motion: reduce leak sang mọi story
  // chạy sau và gây fail khó truy vết (animationName 'none').
  try {
    const { cdp } = await import('vitest/browser');
    const send = (
      cdp() as unknown as {
        send: (
          method: string,
          params: Record<string, unknown>,
        ) => Promise<unknown>;
      }
    ).send.bind(cdp());
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: '' }],
    });
  } catch {
    // Provider không có CDP nên emulation chưa từng bật được, không cần reset.
  }
});
