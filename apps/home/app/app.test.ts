import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import App from './app.vue';

describe('app.vue', () => {
  it('renders the homepage heading', () => {
    const wrapper = mount(App);
    expect(wrapper.find('h1').text()).toBe('Ecoma — Trang chủ');
  });
});
