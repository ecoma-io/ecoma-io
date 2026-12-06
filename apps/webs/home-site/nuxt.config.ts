import { defineNuxtConfig } from 'nuxt/config';

export default defineNuxtConfig({
  compatibilityDate: '2026-10-05',
  devtools: { enabled: true, telemetry: false, timeline: { enabled: true } },
  modules: ['@nuxt/eslint'],
  typescript: {
    typeCheck: true,
    tsConfig: {
      extends: '../../../../tsconfig.base.json', // Nuxt chép nguyên văn chuỗi này sang `./.nuxt/tsconfig.json`, nên nó phải là đường dẫn tương đối so với thư mục đó
    },
  },
  vite: {
    server: {
      // Cho phép truy cập dev server qua LAN/Tailscale vì hostname truy cập
      // không nằm trong allowlist mặc định của Vite.
      allowedHosts: true,
    },
  },
});
