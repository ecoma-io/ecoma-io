/**
 * Root mặc định: thư mục gốc repository (manifest và `.toolchains` ở đó),
 * override bằng `TOOLCHAIN_MANAGER_ROOT`; không override thì lấy thư mục tiến
 * trình đang chạy, vì CLI được gọi từ root qua `pnpm dx`.
 * @returns Đường dẫn thư mục gốc workspace.
 */
export function workspaceRoot(): string {
  return process.env.TOOLCHAIN_MANAGER_ROOT ?? process.cwd();
}
