import { mount } from '@vue/test-utils';
import { computed, nextTick, toValue } from 'vue';
import { createI18n } from 'vue-i18n';
import { describe, expect, it } from 'vitest';
import Index from './index.vue';
import en from '../../i18n/locales/en.json';
import viMessages from '../../i18n/locales/vi.json';

type AppLocale = 'en' | 'vi';

interface HeadOptions {
  title?: unknown;
}

function mountPage(initialLocale: AppLocale) {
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
  });
  (globalThis as Record<string, unknown>).useHead = (options: HeadOptions) => {
    headOptions.push(options);
  };
  const wrapper = mount(Index, { global: { plugins: [i18n] } });
  return { wrapper, i18n, headOptions };
}

describe('pages/index.vue', () => {
  it('renders the homepage copy and document title from the active locale', () => {
    const { wrapper, headOptions } = mountPage('en');
    expect(wrapper.find('h1').text()).toBe('Ecoma — Home');
    expect(wrapper.find('p').text()).toBe(
      'Ecoma homepage. Content is being built.',
    );
    expect(toValue(headOptions[0]?.title as string)).toBe('Ecoma — Home');
  });

  it('follows a locale switch in the rendered copy and document title', async () => {
    const { wrapper, i18n, headOptions } = mountPage('en');
    i18n.global.locale.value = 'vi';
    await nextTick();
    expect(wrapper.find('h1').text()).toBe('Ecoma — Trang chủ');
    expect(wrapper.find('p').text()).toBe(
      'Trang chủ Ecoma. Nội dung đang được xây dựng.',
    );
    expect(toValue(headOptions[0]?.title as string)).toBe('Ecoma — Trang chủ');
  });
});
