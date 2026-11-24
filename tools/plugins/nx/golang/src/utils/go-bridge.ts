import { execSync } from 'child_process';

const IMPORT_PATTERNS = {
  /**
   * @see https://go.dev/ref/spec#ImportPath
   */
  import: {
    single: /import\s+(?:[.\w]+\s+)?"([^"]+)"/g,
    block: /import\s+\(([\s\S]*?)\)/g,
    path: /(?:[.\w]+\s+)?"([^"]+)"/g,
  },
} as const;

/**
 * @param cwd - the current working directory where the command should be executed.
 * @param failSilently - if true, the function will return an empty string instead of throwing an error when the command fails.
 * @returns The output of the `go list -m -json` command as a string, or `null` when the bridge fails to compute it.
 * @throws Will throw an error if the command fails and `failSilently` is false.
 */
export const getGoModules = (
  cwd: string,
  failSilently: boolean,
): string | null => {
  try {
    return execSync('go list -m -json', {
      encoding: 'utf-8',
      cwd,
      stdio: ['ignore'],
      windowsHide: true,
    });
  } catch (error) {
    if (failSilently) {
      return '';
    } else {
      throw error;
    }
  }
};

/**
 * @param content - import declarations to parse as a string
 * @returns Danh sách path import theo thứ tự xuất hiện.
 */
export const parseGoList = (content: string): string[] => {
  const patterns = IMPORT_PATTERNS.import;
  const paths: string[] = [];

  // Extract from single declarations
  for (const [, path] of content.matchAll(patterns.single)) {
    // Capture group không khớp thì không có path để lấy.
    if (path) {
      paths.push(path);
    }
  }

  // Extract from block declarations
  for (const [, blockContent] of content.matchAll(patterns.block)) {
    if (blockContent) {
      for (const [, path] of blockContent.matchAll(patterns.path)) {
        if (path) {
          paths.push(path);
        }
      }
    }
  }

  return paths;
};
