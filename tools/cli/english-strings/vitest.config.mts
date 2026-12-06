import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  cacheDir: '../../../.cache/vite/tools/cli/english-strings',
  root: import.meta.dirname,
  // No tsconfigPaths here: this project imports no @workspace/* via paths,
  // and the `tree-sitter` remap in tsconfig is types-only — runtime must hit
  // node_modules to load the real native bindings.
  test: {
    coverage: {
      enabled: true,
      provider: 'v8' as const,
      reportsDirectory: './coverage',
      thresholds: {
        branches: 80,
        functions: 80,
        lines: 80,
        statements: 80,
      },
    },
    environment: 'node',
    fsModuleCache: true,
    fsModuleCachePath: '../../../.cache/vitest',
    globals: true,
    include: [
      '{src,tests,utils}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
    ],
    name: '@workspace/english-strings',
    reporters: ['default'],
    testTimeout: 120_000,
    watch: false,
  },
}));
