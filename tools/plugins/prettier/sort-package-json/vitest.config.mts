import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  cacheDir: '../../../../.cache/vite/tools/plugins/prettier/sort-package-json',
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
    environment: 'node',
    fsModuleCache: true,
    fsModuleCachePath: '../../../../.cache/vitest',
    globals: true,
    include: [
      '{src,tests,utils}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
    ],
    name: 'prettier-plugin-sort-package-json',
    reporters: ['default'],
    testTimeout: 120_000,
    watch: false,
  },
}));
