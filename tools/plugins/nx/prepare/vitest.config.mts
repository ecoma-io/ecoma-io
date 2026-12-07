import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  cacheDir: '../../../../.cache/vite/tools/plugins/nx/prepare',
  root: import.meta.dirname,
  // Resolve @workspace/test-utils và @workspace/nx-plugin-shared qua
  // tsconfig.base.json paths: Vite 8 mặc định KHÔNG bật tsconfigPaths
  // (tham khảo tools/cli/code-review).
  resolve: { tsconfigPaths: true },
  test: {
    fsModuleCache: true,
    fsModuleCachePath: '../../../../.cache/vitest',
    environment: 'node',
    globals: true,
    include: [
      '{src,tests,utils}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
    ],
    name: '@workspace/nx-plugin-prepare',
    reporters: ['default'],
    testTimeout: 120_000,
    watch: false,
  },
}));
