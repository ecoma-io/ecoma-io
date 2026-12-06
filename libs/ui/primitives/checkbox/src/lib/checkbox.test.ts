import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { playSound } from '@workspace/ui-foundation';

import { Checkbox, checkboxVariants } from '../index';

vi.mock('@workspace/ui-foundation', () => ({ playSound: vi.fn() }));

describe('Checkbox', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders role=checkbox on the reka-ui button root', () => {
    const wrapper = mount(Checkbox);
    const root = wrapper.find('[role="checkbox"]');
    expect(root.exists()).toBe(true);
    expect(root.element.tagName).toBe('BUTTON');
    expect(root.attributes('aria-checked')).toBe('false');
  });

  it('toggles aria-checked and emits update:modelValue on click', async () => {
    const wrapper = mount(Checkbox);
    const root = wrapper.find('[role="checkbox"]');
    await root.trigger('click');
    expect(root.attributes('aria-checked')).toBe('true');
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([true]);
  });

  it('reflects a controlled modelValue of true as checked with an indicator icon', () => {
    const wrapper = mount(Checkbox, { props: { modelValue: true } });
    const root = wrapper.find('[role="checkbox"]');
    expect(root.attributes('aria-checked')).toBe('true');
    expect(root.attributes('data-state')).toBe('checked');
    expect(root.find('svg').exists()).toBe(true);
  });

  it('sets aria-checked=mixed for the indeterminate model value', () => {
    const wrapper = mount(Checkbox, {
      props: { modelValue: 'indeterminate' },
    });
    const root = wrapper.find('[role="checkbox"]');
    expect(root.attributes('aria-checked')).toBe('mixed');
    expect(root.attributes('data-state')).toBe('indeterminate');
  });

  it('applies the default size variant classes', () => {
    const wrapper = mount(Checkbox);
    expect(wrapper.find('[role="checkbox"]').classes()).toEqual(
      expect.arrayContaining(checkboxVariants().split(' ')),
    );
  });

  it('distinguishes size variants by class', () => {
    const small = mount(Checkbox, { props: { size: 'sm' } });
    const large = mount(Checkbox, { props: { size: 'lg' } });
    expect(small.find('[role="checkbox"]').classes()).toContain('size-6');
    expect(large.find('[role="checkbox"]').classes()).toContain('size-8');
  });

  it('merges consumer class with variant classes without dropping either', () => {
    const wrapper = mount(Checkbox, { attrs: { class: 'custom-class' } });
    const classes = wrapper.find('[role="checkbox"]').classes();
    expect(classes).toContain('custom-class');
    expect(classes).toEqual(
      expect.arrayContaining(checkboxVariants().split(' ')),
    );
  });

  it('renders the hidden form input when name is provided', () => {
    const named = mount(Checkbox, {
      props: { name: 'terms' },
      attrs: { id: 'terms-checkbox' },
    });
    expect(named.find('input[type="checkbox"][name="terms"]').exists()).toBe(
      true,
    );
    const unnamed = mount(Checkbox);
    expect(unnamed.find('input[type="checkbox"]').exists()).toBe(false);
  });

  it('forwards native attributes to the checkbox root', () => {
    const wrapper = mount(Checkbox, {
      attrs: { id: 'newsletter', 'data-testid': 'newsletter-box' },
    });
    const root = wrapper.find('[role="checkbox"]');
    expect(root.attributes('id')).toBe('newsletter');
    expect(root.attributes('data-testid')).toBe('newsletter-box');
  });

  it('disables interaction via the disabled prop', async () => {
    const wrapper = mount(Checkbox, { props: { disabled: true } });
    const root = wrapper.find('[role="checkbox"]');
    expect(root.attributes('data-disabled')).toBeDefined();
    await root.trigger('click');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
  });

  it('plays the check sound when clicked', async () => {
    const wrapper = mount(Checkbox);
    await wrapper.find('[role="checkbox"]').trigger('click');
    expect(playSound).toHaveBeenCalledWith('check');
  });

  it('runs a consumer onClick alongside the built-in sound handler', async () => {
    const onClick = vi.fn();
    const wrapper = mount(Checkbox, { attrs: { onClick } });
    await wrapper.find('[role="checkbox"]').trigger('click');
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(playSound).toHaveBeenCalledWith('check');
  });
});
