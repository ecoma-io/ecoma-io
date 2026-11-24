import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  cacheDir:
    process.env.VITEST_CACHE_DIR ||
    '../../../../.cache/vitest/tools/plugins/nx/prepare',
  root: import.meta.dirname,
  // Resolve @ecoma-io/test-utils và @ecoma-io/nx-plugin-shared qua
  // tsconfig.base.json paths: Vite 8 mặc định KHÔNG bật tsconfigPaths
  // (tham khảo tools/cli/ci-watch).
  resolve: { tsconfigPaths: true },
  test: {
    environment: 'node',
    globals: true,
    include: [
      '{src,tests,utils}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
    ],
    name: '@ecoma-io/nx-plugin-prepare',
    reporters: ['default'],
    testTimeout: 120_000,
    watch: false,
  },
}));
