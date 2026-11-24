import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  cacheDir:
    process.env.VITEST_CACHE_DIR ||
    '../../../../.cache/vitest/tools/plugins/commitlint/mood',
  root: import.meta.dirname,
  test: {
    coverage: {
      enabled: true,
      provider: 'v8' as const,
      // Chỉ đo source của project này — fast-tag-pos để external, không đo
      // coverage cho code upstream của nó.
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
    name: '@ecoma-io/commitlint-plugin-mood',
    reporters: ['default'],
    testTimeout: 120_000,
    watch: false,
  },
}));
