import * as path from 'node:path';

export const worktreeRootFrom = (fileDir: string): string =>
  path.resolve(fileDir, '..', '..', '..', '..');
