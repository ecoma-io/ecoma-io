import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  cacheDir: '../../../../.cache/vite/libs/ui/primitives/dropdown-menu',
  plugins: [vue()],
  root: import.meta.dirname,
  // Resolve @workspace/ui-* qua tsconfig.base.json paths: unit test của
  // primitive cross-import package anh em (pattern của ui-field) cần tường
  // minh — Vite 8 mặc định KHÔNG bật tsconfigPaths.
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
    environment: 'happy-dom',
    pool: 'vmThreads',
    fsModuleCache: true,
    fsModuleCachePath: '../../../../.cache/vitest',
    globals: true,
    include: [
      '{src,tests,utils}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
    ],
    name: '@workspace/ui-dropdown-menu',
    reporters: ['default'],
    testTimeout: 120_000,
    watch: false,
  },
}));
