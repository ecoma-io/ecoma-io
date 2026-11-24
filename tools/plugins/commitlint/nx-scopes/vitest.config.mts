import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  cacheDir:
    process.env.VITEST_CACHE_DIR ||
    '../../../../.cache/vitest/tools/plugins/commitlint/nx-scopes',
  root: import.meta.dirname,
  // Resolve @ecoma-io/test-utils qua tsconfig.base.json paths: Vite 8 mặc
  // định KHÔNG bật tsconfigPaths (tham khảo tools/plugins/nx/lint).
  resolve: { tsconfigPaths: true },
  test: {
    coverage: {
      enabled: true,
      provider: 'v8' as const,
      include: ['src/**'],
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
    name: '@ecoma-io/commitlint-plugin-nx-scopes',
    reporters: ['default'],
    testTimeout: 120_000,
    watch: false,
  },
}));
