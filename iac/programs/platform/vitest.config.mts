import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  cacheDir: '../../../.cache/vite/iac/programs/platform',
  resolve: {
    alias: {
      '@workspace/deployment-id': fileURLToPath(
        new URL(
          '../../../libs/foundation/deployment-id/index.ts',
          import.meta.url,
        ),
      ),
    },
  },
  root: import.meta.dirname,
  test: {
    coverage: {
      enabled: true,
      provider: 'v8' as const,
      reportsDirectory: './coverage',
      include: ['src/traefik.ts', 'src/db-admin-sql.ts'],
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
    name: '@workspace/iac-platform',
    reporters: ['default'],
    testTimeout: 120_000,
    watch: false,
  },
}));
