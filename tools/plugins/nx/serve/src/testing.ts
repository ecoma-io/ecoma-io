import type { CreateNodesContext } from '@nx/devkit';

import { createTempFixture } from '@workspace/test-utils';

// Dùng chung cho các unit test đặt cạnh module; chỉ được import từ *.test.ts.

const fixtures: { cleanup(): void }[] = [];

export function createFixture(files: Record<string, string>): string {
  const fixture = createTempFixture({ files, prefix: 'nx-plugin-serve-' });
  fixtures.push(fixture);
  return fixture.dir;
}

export function cleanupTempDirs(): void {
  for (const fixture of fixtures.splice(0)) {
    fixture.cleanup();
  }
}

export function contextFor(workspaceRoot: string): CreateNodesContext {
  return {
    workspaceRoot,
    nxJsonConfiguration: {},
  };
}

export type ServeTarget = {
  command?: string;
  cache?: boolean;
  continuous?: boolean;
  options?: { cwd?: string };
  metadata?: { technologies?: string[]; description?: string };
};
