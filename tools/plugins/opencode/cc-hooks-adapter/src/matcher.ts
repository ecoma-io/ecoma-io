/**
 * Kiểm tra một hook có nên chạy hay không dựa trên matcher.
 * @param matcher - Pattern regex lấy từ settings (có thể bỏ trống)
 * @param value - Giá trị để so khớp (thường là tên tool). Nếu undefined thì luôn khớp.
 * @returns true nếu hook nên chạy; matcher không compile được được coi như khớp
 * toàn bộ (fail closed) kèm warning, để một gate hook không bị vô hiệu lặng lẽ.
 */
export function matchHook(
  matcher: string | undefined,
  value: string | undefined,
): boolean {
  if (value === undefined) return true;

  if (!matcher || matcher === '*') return true;

  try {
    const regex = new RegExp(matcher, 'i');
    return regex.test(value);
  } catch (error) {
    console.warn(
      `[claude-hooks] Invalid hook matcher ${JSON.stringify(matcher)} (${String(error)}); running the hook on every matching event (fail closed)`,
    );
    return true;
  }
}
