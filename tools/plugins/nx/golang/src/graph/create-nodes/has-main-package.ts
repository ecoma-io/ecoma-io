import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PACKAGE_MAIN_REGEX = /^[ \t]*package[ \t]+main\b/m;
const popularMainFiles = ['main.go', 'cmd.go', 'app.go', 'server.go'];

/**
 * @param filePath - đường dẫn tới file Go nguồn
 * @returns boolean - true nếu file chứa "package main"
 */
const fileHasMainPackage = (filePath: string): boolean => {
  try {
    const content = readFileSync(filePath, 'utf-8');
    return PACKAGE_MAIN_REGEX.test(content);
  } catch {
    return false;
  }
};

/**
 * Xác định project root có chứa main package hay không bằng cách dò các file
 * Go nguồn phổ biến khai báo "package main".
 * @param workspaceRoot - đường dẫn tuyệt đối tới workspace root
 * @param projectRoot - đường dẫn project tương đối so với workspace root
 * @param projectName - tên project, dùng để dò thêm file `{projectName}.go`
 * @returns boolean - true nếu project chứa main package
 */
export const hasMainPackage = (
  workspaceRoot: string,
  projectRoot: string,
  projectName: string | undefined,
): boolean => {
  const projectPath = join(workspaceRoot, projectRoot);

  if (!existsSync(projectPath)) {
    return false;
  }

  const commonPatterns = [
    ...popularMainFiles,
    ...(projectName ? [`${projectName}.go`, `cmd/${projectName}/main.go`] : []),
  ];

  for (const pattern of commonPatterns) {
    const filePath = join(projectPath, pattern);
    if (existsSync(filePath) && fileHasMainPackage(filePath)) {
      return true;
    }
  }

  return false;
};
