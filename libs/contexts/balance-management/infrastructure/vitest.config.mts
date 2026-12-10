import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  cacheDir:
    '../../../../.cache/vite/libs/contexts/balance-management/infrastructure',
  root: import.meta.dirname,
  resolve: {
    tsconfigPaths: true,
  },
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
    include: ['{src,tests}/**/*.test.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    name: '@workspace/balance-management-infrastructure',
    reporters: ['default'],
    testTimeout: 120_000,
    watch: false,
  },
}));
