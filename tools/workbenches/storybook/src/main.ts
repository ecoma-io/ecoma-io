import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import type { StorybookConfig } from '@storybook/vue3-vite';

// Storybook tập trung duy nhất của workspace: stories vẫn colocated trong từng
// project UI (libs/ui/**), portal chỉ discovery qua glob nên thêm component
// mới không cần đụng file này. Glob tính từ configDir (.storybook).
const config: StorybookConfig = {
  core: {
    disableTelemetry: true,
    disableWhatsNewNotifications: true,
  },
  features: {
    sidebarOnboardingChecklist: false,
    menuOnboardingChecklist: false,
    docgenServer: true,
  },
  framework: {
    name: '@storybook/vue3-vite',
    // SB11: options is required in the framework object type.
    options: {},
  },
  stories: ['../../../../libs/ui/**/*.stories.ts'],
  addons: [
    '@storybook/addon-a11y',
    '@storybook/addon-docs',
    '@storybook/addon-themes',
    '@storybook/addon-vitest',
  ],
  viteFinal(viteConfig) {
    viteConfig.plugins = [
      ...(viteConfig.plugins ?? []),
      // Framework vue3-vite của SB10 chỉ thêm template compilation, plugin
      // Vue SFC phải tự khai báo, xử lý cả .vue ở ui lẫn stories.
      vue(),
      // Biên dịch foundation.css (import trong preview.ts) với Tailwind 4:
      // cùng pipeline CSS như app thật, token không bị nhân bản.
      tailwindcss(),
    ];
    // Resolve @workspace/ui-button, @workspace/ui-foundation… về source của lib
    // qua tsconfig paths, để stories import đúng như một app tiêu thụ package.
    // Dùng tuỳ chọn native của Vite 8 thay plugin vite-tsconfig-paths (plugin
    // chỉ còn cần cho <8).
    viteConfig.resolve = {
      ...viteConfig.resolve,
      tsconfigPaths: true,
    };
    return viteConfig;
  },
};

export default config;
