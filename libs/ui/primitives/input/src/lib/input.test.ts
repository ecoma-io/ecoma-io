import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import { Input, inputVariants } from '../index';

describe('Input', () => {
  it('renders a native input element', () => {
    const wrapper = mount(Input);
    expect(wrapper.find('input').exists()).toBe(true);
  });

  it('applies the default size variant classes', () => {
    const wrapper = mount(Input);
    expect(wrapper.find('input').classes()).toEqual(
      expect.arrayContaining(inputVariants().split(' ')),
    );
  });

  it('merges consumer class with variant classes without dropping either', () => {
    const wrapper = mount(Input, { attrs: { class: 'custom-class' } });
    const classes = wrapper.find('input').classes();
    expect(classes).toContain('custom-class');
    expect(classes).toEqual(expect.arrayContaining(inputVariants().split(' ')));
  });

  it('supports v-model two-way binding', async () => {
    const wrapper = mount(Input, { props: { modelValue: 'initial' } });
    const input = wrapper.find('input');
    expect(input.element.value).toBe('initial');
    await input.setValue('changed');
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['changed']);
  });

  it('forwards native attributes to the input element', () => {
    const wrapper = mount(Input, {
      attrs: {
        id: 'email',
        name: 'email',
        type: 'email',
        placeholder: 'you@example.com',
        'data-testid': 'email-input',
      },
    });
    const input = wrapper.find('input');
    expect(input.attributes('id')).toBe('email');
    expect(input.attributes('name')).toBe('email');
    expect(input.attributes('type')).toBe('email');
    expect(input.attributes('placeholder')).toBe('you@example.com');
    expect(input.attributes('data-testid')).toBe('email-input');
  });

  it('sets aria-invalid only when invalid is true', () => {
    const invalid = mount(Input, { props: { invalid: true } });
    expect(invalid.find('input').attributes('aria-invalid')).toBe('true');
    const valid = mount(Input, { props: { invalid: false } });
    expect(valid.find('input').attributes('aria-invalid')).toBeUndefined();
  });

  it('lets a consumer-passed aria-invalid attribute win over the invalid prop', () => {
    // mergeProps của Vue: attr ngoài là last-wins; pin hành vi để Field
    // composite không bất ngờ (xem comment trong input.vue).
    const forced = mount(Input, {
      props: { invalid: false },
      attrs: { 'aria-invalid': 'true' },
    });
    expect(forced.find('input').attributes('aria-invalid')).toBe('true');
  });

  it('renders disabled state via native attribute', () => {
    const wrapper = mount(Input, { attrs: { disabled: true } });
    expect(wrapper.find('input').attributes('disabled')).toBeDefined();
  });

  it('distinguishes size variants by class', () => {
    const small = mount(Input, { props: { size: 'sm' } });
    const large = mount(Input, { props: { size: 'lg' } });
    expect(small.find('input').classes()).toContain('h-8');
    expect(large.find('input').classes()).toContain('h-10');
  });
});
