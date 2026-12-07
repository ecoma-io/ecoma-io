import type { CreateNodesContext } from '@nx/devkit';

import { createTempFixture } from '@workspace/test-utils';

// Dùng chung cho các unit test đặt cạnh module; chỉ được import từ *.test.ts.

/**
 * Manifest tối thiểu cho fixture: plugin đọc toolchain.yaml như một bất
 * biến của workspace (config glob của tool cho inputs) nên mọi fixture qua
 * machinery của plugin đều cần file này. Test muốn hành vi manifest-thiếu
 * thì ghi đè key trong `files`.
 */
const FIXTURE_MANIFEST = [
  'schema_version: 3',
  'tools:',
  '  eslint:',
  '    path: node_modules/.bin/eslint',
  '    configs:',
  '      - eslint.config.*',
  '  sqlfluff:',
  '    path: .toolchains/sqlfluff',
  '    configs:',
  '      - .sqlfluff',
  '',
].join('\n');

const fixtures: { cleanup(): void }[] = [];

export function createFixture(files: Record<string, string>): string {
  const fixture = createTempFixture({
    files: { 'toolchain.yaml': FIXTURE_MANIFEST, ...files },
    prefix: 'nx-plugin-lint-',
  });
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

export type LintTarget = {
  command?: string;
  cache?: boolean;
  options?: {
    cwd?: string;
  };
  inputs?: unknown[];
  outputs?: string[];
  metadata?: { technologies?: string[]; description?: string };
};
