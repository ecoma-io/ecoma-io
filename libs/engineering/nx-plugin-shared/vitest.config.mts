import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  cacheDir:
    process.env.VITEST_CACHE_DIR ||
    '../../../.cache/vitest/libs/engineering/nx-plugin-shared',
  root: import.meta.dirname,
  // Resolve @ecoma-io/test-utils qua tsconfig.base.json paths: Vite 8 mặc định
  // KHÔNG bật tsconfigPaths (tham khảo tools/cli/ci-watch).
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
    globals: true,
    include: ['src/**/*.test.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    name: '@ecoma-io/nx-plugin-shared',
    reporters: ['default'],
    testTimeout: 120_000,
    watch: false,
  },
}));
