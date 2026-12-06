import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  cacheDir: '../../../.cache/vite/tools/cli/ci-watch',
  root: import.meta.dirname,
  // Resolve @workspace/ui-* qua tsconfig.base.json paths: unit test của
  // primitive cross-import package anh em (pattern của ui-field) cần tường
  // minh vì Vite 8 mặc định KHÔNG bật tsconfigPaths.
  resolve: { tsconfigPaths: true },
  test: {
    coverage: {
      enabled: true,
      provider: 'v8' as const,
      reportsDirectory: './coverage',
      // Loại glue citty + bin khỏi coverage: chỉ chạy được với CLI thật,
      // logic đã được test đầy đủ ở các module thuần.
      exclude: ['index.ts', 'src/watch-command.ts'],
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
    include: ['{src,tests}/**/*.test.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    name: '@workspace/ci-watch',
    reporters: ['default'],
    testTimeout: 120_000,
    watch: false,
  },
}));
