/// <reference types='vitest' />
import { playwright } from '@vitest/browser-playwright';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../../.cache/vite/apps/webs/provider-site',
  // `vue()` transform component `.vue` cho spec mount trực tiếp file SFC.
  plugins: [vue()],
  test: {
    fsModuleCache: true,
    fsModuleCachePath: '../../../.cache/vitest',
    watch: false,
    globals: true,
    reporters: ['default'],
    coverage: {
      reportsDirectory: './test-output/vitest/coverage',
      provider: 'v8' as const,
    },
    projects: [
      {
        test: {
          name: '@workspace/provider-site:dom',
          environment: 'happy-dom',
          pool: 'vmThreads',
          include: ['app/**/*.test.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
        },
      },
      {
        test: {
          name: '@workspace/provider-site:browser',
          include: ['tests/**/*.spec.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
          browser: {
            enabled: true,
            provider: playwright(),
            instances: [{ browser: 'chromium' }],
            // `headless` mặc định theo `process.env.CI`, nên chạy local sẽ mở
            // cửa sổ chromium rồi đóng ngay.
            headless: true,
          },
        },
      },
    ],
  },
  // Hai `include` trên phải rời nhau: file khớp cả hai sẽ chạy hai lần.
}));
