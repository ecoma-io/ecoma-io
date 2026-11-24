import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  cacheDir:
    process.env.VITEST_CACHE_DIR ||
    '../../../../.cache/vitest/libs/ui/composites/field',
  plugins: [vue()],
  // Composite của field tiêu thụ @ecoma-io/ui-label qua package name đúng
  // như consumer thật; Vite 8 resolve tsconfig paths phải bật tường minh
  // (default false — khác config của storybook đã bật sẵn).
  resolve: { tsconfigPaths: true },
  root: import.meta.dirname,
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
    environment: 'happy-dom',
    pool: 'vmThreads',
    globals: true,
    include: ['src/**/*.test.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    name: '@ecoma-io/ui-field',
    reporters: ['default'],
    testTimeout: 120_000,
    watch: false,
  },
}));
