import tailwindcss from '@tailwindcss/vite';
import { defineNuxtConfig } from 'nuxt/config';
import { resolveTextDirection } from '../../../libs/foundation/ui-foundation/src/localization/locale';

export default defineNuxtConfig({
  compatibilityDate: '2026-10-05',
  // SPA-only: toàn bộ nội dung nằm sau đăng nhập, không có yêu cầu SEO.
  ssr: false,
  devtools: { enabled: true, telemetry: false, timeline: { enabled: true } },
  modules: ['@nuxt/eslint', '@nuxtjs/i18n'],
  css: ['~/assets/css/main.css'],
  i18n: {
    defaultLocale: 'en',
    strategy: 'no_prefix',
    locales: [
      {
        code: 'en',
        language: 'en',
        file: 'en.json',
        dir: resolveTextDirection('en'),
      },
      {
        code: 'vi',
        language: 'vi',
        file: 'vi.json',
        dir: resolveTextDirection('vi'),
      },
    ],
    detectBrowserLanguage: false,
  },
  typescript: {
    typeCheck: true,
    tsConfig: {
      extends: '../../../../tsconfig.base.json', // Nuxt chép nguyên văn chuỗi này sang `./.nuxt/tsconfig.json`, nên nó phải là đường dẫn tương đối so với thư mục đó
    },
  },
  vite: {
    plugins: [tailwindcss()],
    server: {
      // Cho phép truy cập dev server qua LAN/Tailscale vì hostname truy cập
      // không nằm trong allowlist mặc định của Vite.
      allowedHosts: true,
    },
  },
});
