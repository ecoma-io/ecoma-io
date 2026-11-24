import { mount } from '@vue/test-utils';
import { expect, it } from 'vitest';
import App from './app.vue';

it('renders the homepage heading in a real browser', () => {
  const wrapper = mount(App);
  expect(wrapper.find('h1').text()).toBe('Ecoma — Trang chủ');
});
