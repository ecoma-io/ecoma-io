import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

// Mirror phạm vi quét của Nx: nó nhận mọi project.json kể cả trong
// dot-directory (.github, .agents là project thật của workspace), chỉ loại
// .git và cache .nx; thư mục build/generated không chứa project thật.
const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'out-tsc',
  'coverage',
  '.git',
  '.nx',
]);

/**
 * Liệt kê tên project Nx bằng walk project.json thay vì graph engine của Nx.
 * config-nx-scopes upstream phải spawn child process vì Nx chọn workspace
 * root theo cwd lúc load; walk filesystem không có ràng buộc đó và canary test
 * xác minh kết quả khớp 1:1 với `nx show projects`.
 * @param cwd - Workspace root; mặc định process.cwd() vì rule function của
 * commitlint không nhận ctx cwd, còn mọi runner của repo (hook git, CI,
 * editor extension) đều chạy tại workspace root.
 * @returns Tên project đã sort tăng dần.
 */
export function getProjects(cwd: string = process.cwd()): string[] {
  const names: string[] = [];
  const stack: string[] = [cwd];
  for (let dir = stack.pop(); dir !== undefined; dir = stack.pop()) {
    const entries = readdirSync(dir, { withFileTypes: true });
    const manifest = entries.find(
      (entry) => entry.isFile() && entry.name === 'project.json',
    );
    const subdirs = entries
      .filter((entry) => entry.isDirectory() && !IGNORED_DIRS.has(entry.name))
      .map((entry) => join(dir, entry.name));
    if (manifest !== undefined) {
      names.push(readProjectName(join(dir, manifest.name), dir));
    }
    // Root luôn được descend vì project root vừa là project vừa chứa mọi
    // project con. Project con đã có manifest thì subtree thuộc về nó, mirror
    // isInsideExistingProject của nx-plugin-shared, để project.json vendored
    // bên trong project không sinh phantom scope.
    if (manifest === undefined || dir === cwd) {
      stack.push(...subdirs);
    }
  }
  return names.sort();
}

function readProjectName(file: string, dir: string): string {
  let name: unknown;
  try {
    name = (JSON.parse(readFileSync(file, 'utf8')) as { name?: unknown }).name;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Unable to read the project name from ${file}: ${reason}`, {
      cause: error,
    });
  }
  const resolved =
    typeof name === 'string' && name !== '' ? name : basename(dir);
  // Tên package npm-scoped bỏ prefix scope như config-nx-scopes upstream.
  return resolved.startsWith('@')
    ? (resolved.split('/')[1] ?? resolved)
    : resolved;
}
