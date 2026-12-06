import { playwright } from '@vitest/browser-playwright';
import storybookTestPlugin from '@storybook/addon-vitest/vitest-plugin';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { join } from 'node:path';

// Browser component tests của toàn workspace UI: stories colocated trong
// libs/ui/** được plugin storybookTest thu thập qua globs trong
// .storybook/main.ts, tách bạch hoàn toàn khỏi unit tests jsdom của từng
// project UI (mỗi project giữ vitest.config riêng, hành vi không đổi). Chạy
// Chromium thật qua Playwright, không cần Storybook dev server. Kiểm tra a11y
// chạy nhờ preview annotations mà addon-vitest tự cấp từ addons trong
// .storybook/main.ts, kết hợp tham số `a11y.test: 'error'` trong preview.ts.
//
// configDir mặc định '.storybook' tính từ file config này.
const storybookPlugins = await storybookTestPlugin({
  configDir: join(import.meta.dirname, 'src'),
});

// addon-docs luôn bơm react* vào optimizeDeps.include (docs UI của nó viết bằng
// React), nhưng workspace Vue-only không resolve được react từ root. Vitest
// browser mode chỉ render stories (không render docs) nên không cần: lọc bỏ để
// tắt warning "Failed to resolve dependency".
const stripReactOptimizeDeps: Plugin = {
  name: 'ecoma:strip-react-optimize-deps',
  config(config) {
    if (config.optimizeDeps?.include) {
      config.optimizeDeps.include = config.optimizeDeps.include.filter(
        (dep) => !dep.startsWith('react'),
      );
    }
  },
};

export default defineConfig(() => ({
  cacheDir: '../../../.cache/vite/tools/workbenches/storybook',
  root: import.meta.dirname,
  resolve: {
    alias: {
      // Vuông hoá mixed-build Vue compiler: optimizer pre-bundle "vue" resolve
      // @vue/compiler-core qua điều kiện require (shim index.js → compiler-core
      // .cjs.js, build mà baseParse chỉ warn "will be ignored" và bỏ qua
      // decoder) trong khi @vue/compiler-dom đi qua điều kiện module
      // (esm-bundler, đặt decodeEntities: decodeHtmlBrowser). Cặp build mâu
      // thuẫn này in một warning mỗi story dùng runtime template. Alias ép
      // compiler-core về esm-bundler như compiler-dom.
      '@vue/compiler-core':
        '@vue/compiler-core/dist/compiler-core.esm-bundler.js',
    },
  },
  optimizeDeps: {
    // Xem resolve.alias ở trên: optimizer bỏ qua alias khi pre-bundle, nên
    // exclude cả cây vue + compiler-* để dev server transform trực tiếp qua
    // alias (pre-bundle vẫn resolve lẫn CJS/ESM).
    exclude: [
      'vue',
      '@vue/compiler-core',
      '@vue/compiler-dom',
      '@vue/compiler-ssr',
      '@vue/compiler-sfc',
      '@vue/runtime-dom',
      '@vue/runtime-core',
      '@vue/shared',
      '@vue/reactivity',
      '@vue/server-renderer',
    ],
  },
  plugins: [...storybookPlugins, stripReactOptimizeDeps],
  test: {
    fsModuleCache: true,
    fsModuleCachePath: '../../../.cache/vitest',
    name: '@workspace/storybook',
    // Guard runtime-error toàn cục: console.error / pageerror /
    // unhandledrejection trong browser là fail test (src/test-setup.ts).
    setupFiles: ['./src/test-setup.ts'],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: 'chromium' as const }],
    },
    reporters: ['default'],
    // CDP của vitest/browser (dùng bởi story ReducedMotion để emulate
    // prefers-reduced-motion qua Emulation.setEmulatedMedia) yêu cầu cả hai
    // cờ API này, vốn mặc định tắt. Test chỉ đọc computed style, không ghi file
    // hay exec; bật có kiểm soát trong phạm vi browser-test project này.
    api: { allowExec: true, allowWrite: true },
    testTimeout: 120_000,
    watch: false,
  },
}));
