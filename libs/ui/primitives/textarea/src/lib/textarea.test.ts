import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import { Textarea, textareaVariants } from '../index';

describe('Textarea', () => {
  it('renders a native textarea element', () => {
    const wrapper = mount(Textarea);
    expect(wrapper.find('textarea').exists()).toBe(true);
  });

  it('applies the default size variant classes', () => {
    const wrapper = mount(Textarea);
    expect(wrapper.find('textarea').classes()).toEqual(
      expect.arrayContaining(textareaVariants().split(' ')),
    );
  });

  it('merges consumer class with variant classes without dropping either', () => {
    const wrapper = mount(Textarea, { attrs: { class: 'custom-class' } });
    const classes = wrapper.find('textarea').classes();
    expect(classes).toContain('custom-class');
    expect(classes).toEqual(
      expect.arrayContaining(textareaVariants().split(' ')),
    );
  });

  it('supports v-model two-way binding', async () => {
    const wrapper = mount(Textarea, { props: { modelValue: 'initial' } });
    const textarea = wrapper.find('textarea');
    expect(textarea.element.value).toBe('initial');
    await textarea.setValue('changed');
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['changed']);
  });

  it('forwards native attributes to the textarea element', () => {
    const wrapper = mount(Textarea, {
      attrs: {
        id: 'bio',
        name: 'bio',
        rows: 4,
        placeholder: 'Giới thiệu bản thân',
        'data-testid': 'bio-textarea',
      },
    });
    const textarea = wrapper.find('textarea');
    expect(textarea.attributes('id')).toBe('bio');
    expect(textarea.attributes('name')).toBe('bio');
    expect(textarea.attributes('rows')).toBe('4');
    expect(textarea.attributes('placeholder')).toBe('Giới thiệu bản thân');
    expect(textarea.attributes('data-testid')).toBe('bio-textarea');
  });

  it('sets aria-invalid only when invalid is true', () => {
    const invalid = mount(Textarea, { props: { invalid: true } });
    expect(invalid.find('textarea').attributes('aria-invalid')).toBe('true');
    const valid = mount(Textarea, { props: { invalid: false } });
    expect(valid.find('textarea').attributes('aria-invalid')).toBeUndefined();
  });

  it('lets a consumer-passed aria-invalid attribute win over the invalid prop', () => {
    // mergeProps của Vue: attr ngoài là last-wins, pin hành vi để Field
    // composite không bất ngờ (xem comment trong textarea.vue).
    const forced = mount(Textarea, {
      props: { invalid: false },
      attrs: { 'aria-invalid': 'true' },
    });
    expect(forced.find('textarea').attributes('aria-invalid')).toBe('true');
  });

  it('renders disabled state via native attribute', () => {
    const wrapper = mount(Textarea, { attrs: { disabled: true } });
    expect(wrapper.find('textarea').attributes('disabled')).toBeDefined();
  });

  it('distinguishes size variants by class', () => {
    const small = mount(Textarea, { props: { size: 'sm' } });
    const large = mount(Textarea, { props: { size: 'lg' } });
    expect(small.find('textarea').classes()).toContain('min-h-16');
    expect(large.find('textarea').classes()).toContain('min-h-24');
  });
});
