import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import { Label, labelVariants } from '../index';

describe('Label', () => {
  it('renders a native label element', () => {
    const wrapper = mount(Label, { slots: { default: 'Họ tên' } });
    expect(wrapper.find('label').exists()).toBe(true);
    expect(wrapper.find('label').text()).toBe('Họ tên');
  });

  it('applies the default size variant classes', () => {
    const wrapper = mount(Label);
    expect(wrapper.find('label').classes()).toEqual(
      expect.arrayContaining(labelVariants().split(' ')),
    );
  });

  it('merges consumer class with variant classes without dropping either', () => {
    const wrapper = mount(Label, { attrs: { class: 'custom-class' } });
    const classes = wrapper.find('label').classes();
    expect(classes).toContain('custom-class');
    expect(classes).toEqual(expect.arrayContaining(labelVariants().split(' ')));
  });

  it('forwards the for attribute to the label element', () => {
    const wrapper = mount(Label, { attrs: { for: 'ecoma-email' } });
    expect(wrapper.find('label').attributes('for')).toBe('ecoma-email');
  });

  it('distinguishes size variants by class', () => {
    const small = mount(Label, { props: { size: 'sm' } });
    const large = mount(Label, { props: { size: 'lg' } });
    expect(small.find('label').classes()).toContain('text-xs');
    expect(large.find('label').classes()).toContain('text-base');
  });
});
