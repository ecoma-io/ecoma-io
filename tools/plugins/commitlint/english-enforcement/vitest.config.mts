import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  cacheDir:
    '../../../../.cache/vite/tools/plugins/commitlint/english-enforcement',
  root: import.meta.dirname,
  test: {
    coverage: {
      enabled: true,
      provider: 'v8' as const,
      // Chỉ đo source của project này — english-validator được bundle qua
      // import và tự chịu coverage trong project của nó.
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
    fsModuleCache: true,
    fsModuleCachePath: '.cache/vitest',
    globals: true,
    include: ['{src,tests}/**/*.test.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    name: '@workspace/commitlint-plugin-english-enforcement',
    reporters: ['default'],
    testTimeout: 120_000,
    watch: false,
  },
}));
