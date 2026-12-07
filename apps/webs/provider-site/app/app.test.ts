import { mount } from '@vue/test-utils';
import { computed, nextTick, toValue } from 'vue';
import { createI18n } from 'vue-i18n';
import { describe, expect, it } from 'vitest';
import App from './app.vue';
import en from '../i18n/locales/en.json';
import viMessages from '../i18n/locales/vi.json';

type AppLocale = 'en' | 'vi';

const localeMeta: Record<AppLocale, { code: string; dir: 'ltr' | 'rtl' }> = {
  en: { code: 'en', dir: 'ltr' },
  vi: { code: 'vi', dir: 'ltr' },
};

interface HeadOptions {
  htmlAttrs?: Record<string, unknown>;
}

function mountApp(initialLocale: AppLocale) {
  const i18n = createI18n({
    legacy: false,
    locale: initialLocale,
    fallbackLocale: initialLocale,
    messages: { en, vi: viMessages },
  });
  const headOptions: HeadOptions[] = [];
  (globalThis as Record<string, unknown>).computed = computed;
  (globalThis as Record<string, unknown>).useI18n = () => ({
    t: i18n.global.t,
    locale: i18n.global.locale,
    localeProperties: computed(() => localeMeta[i18n.global.locale.value]),
  });
  (globalThis as Record<string, unknown>).useHead = (options: HeadOptions) => {
    headOptions.push(options);
  };
  const wrapper = mount(App, { global: { plugins: [i18n] } });
  return { wrapper, i18n, headOptions };
}

describe('app.vue', () => {
  it('renders the provider site copy and wires html lang/dir from the active locale', () => {
    const { wrapper, headOptions } = mountApp('en');
    expect(wrapper.find('h1').text()).toBe('Ecoma — Provider');
    expect(wrapper.find('p').text()).toBe(
      'Ecoma provider site. Content is being built.',
    );
    const htmlAttrs = headOptions[0]?.htmlAttrs ?? {};
    expect(toValue(htmlAttrs.lang as string)).toBe('en');
    expect(toValue(htmlAttrs.dir as string)).toBe('ltr');
  });

  it('follows a locale switch in the rendered copy and html lang', async () => {
    const { wrapper, i18n, headOptions } = mountApp('en');
    i18n.global.locale.value = 'vi';
    await nextTick();
    expect(wrapper.find('h1').text()).toBe('Ecoma — Nhà cung cấp');
    expect(wrapper.find('p').text()).toBe(
      'Trang nhà cung cấp của Ecoma. Nội dung đang được xây dựng.',
    );
    const htmlAttrs = headOptions[0]?.htmlAttrs ?? {};
    expect(toValue(htmlAttrs.lang as string)).toBe('vi');
    expect(toValue(htmlAttrs.dir as string)).toBe('ltr');
  });
});
