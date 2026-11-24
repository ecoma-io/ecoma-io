import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig(() => ({
  cacheDir:
    process.env.VITEST_CACHE_DIR ||
    '../../../../.cache/vitest/libs/ui/primitives/radio-group',
  plugins: [vue()],
  resolve: {
    alias: {
      // Vitest không đọc tsconfig paths: map bare specifier của ui-foundation
      // về source, giống cách storybook resolve qua tsconfigPaths.
      '@ecoma-io/ui-foundation': fileURLToPath(
        new URL('../../foundation/src/index.ts', import.meta.url),
      ),
    },
  },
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
    name: '@ecoma-io/ui-radio-group',
    reporters: ['default'],
    testTimeout: 120_000,
    watch: false,
  },
}));
