import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig(() => ({
  cacheDir: '../../../../.cache/vite/libs/ui/primitives/radio-group',
  plugins: [vue()],
  resolve: {
    alias: {
      // Vitest không đọc tsconfig paths: map bare specifier của ui-foundation
      // về source, giống cách storybook resolve qua tsconfigPaths.
      '@workspace/ui-foundation': fileURLToPath(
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
    fsModuleCache: true,
    fsModuleCachePath: '../../../../.cache/vitest',
    globals: true,
    include: [
      '{src,tests,utils}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
    ],
    name: '@workspace/ui-radio-group',
    reporters: ['default'],
    testTimeout: 120_000,
    watch: false,
  },
}));
