import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  cacheDir: '../../../../.cache/vite/tools/plugins/nx/lint',
  root: import.meta.dirname,
  // Resolve @workspace/test-utils và @workspace/nx-plugin-shared qua
  // tsconfig.base.json paths: Vite 8 mặc định KHÔNG bật tsconfigPaths
  // (tham khảo tools/cli/code-review).
  resolve: { tsconfigPaths: true },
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
    fsModuleCachePath: '../../../../.cache/vitest',
    globals: true,
    include: [
      '{src,tests,utils}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
    ],
    name: '@workspace/nx-plugin-lint',
    reporters: ['default'],
    testTimeout: 120_000,
    watch: false,
  },
}));
