import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Quy tắc skip-root dùng chung bởi các plugin createNodes: manifest/config ở
 * workspace root chỉ được tính là project khi root tự nó có `project.json`,
 * một `package.json` ở root không đủ. Tránh project "ma" ở root trong chế độ
 * single-module.
 * @returns `true` khi projectRoot được tính là project hợp lệ.
 */
export function isRootProject(
  workspaceRoot: string,
  projectRoot: string,
): boolean {
  return projectRoot !== '.' || existsSync(join(workspaceRoot, 'project.json'));
}

/**
 * Manifest lồng sâu bên trong một project đã có `project.json` (ví dụ
 * tsconfig/Cargo.toml vendored trong tools/cli/archify/src/code-analysis)
 * không được sinh project riêng vì project cha sở hữu subtree, project ảo
 * không tên làm gãy project graph. Duyệt các thư mục cha từ gần nhất lên và
 * dừng ở workspace root: root được xét riêng bởi `isRootProject`.
 * @returns `true` khi có một thư mục cha (khác root) đang giữ `project.json`.
 */
export function isInsideExistingProject(
  workspaceRoot: string,
  projectRoot: string,
): boolean {
  let dir = dirname(projectRoot);
  while (dir !== '.' && dir !== '/' && dir !== '') {
    if (existsSync(join(workspaceRoot, dir, 'project.json'))) {
      return true;
    }
    dir = dirname(dir);
  }
  return false;
}
