import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';

import { playSound } from '@workspace/ui-foundation';

import { Switch, switchVariants } from '../index';

vi.mock('@workspace/ui-foundation', () => ({ playSound: vi.fn() }));

describe('Switch', () => {
  it('renders role=switch on the reka-ui button root', () => {
    const wrapper = mount(Switch);
    const root = wrapper.find('[role="switch"]');
    expect(root.exists()).toBe(true);
    expect(root.element.tagName).toBe('BUTTON');
    expect(root.attributes('aria-checked')).toBe('false');
  });

  it('toggles aria-checked and emits update:modelValue on click', async () => {
    const wrapper = mount(Switch);
    const root = wrapper.find('[role="switch"]');
    expect(root.attributes('aria-checked')).toBe('false');
    await root.trigger('click');
    expect(root.attributes('aria-checked')).toBe('true');
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([true]);
  });

  it('reflects a controlled modelValue of true as checked', () => {
    const wrapper = mount(Switch, { props: { modelValue: true } });
    expect(wrapper.find('[role="switch"]').attributes('aria-checked')).toBe(
      'true',
    );
  });

  it('applies the default size variant classes to the track', () => {
    const wrapper = mount(Switch);
    expect(wrapper.find('[role="switch"]').classes()).toEqual(
      expect.arrayContaining(switchVariants().split(' ')),
    );
  });

  it('distinguishes size variants by class', () => {
    const small = mount(Switch, { props: { size: 'sm' } });
    const large = mount(Switch, { props: { size: 'lg' } });
    expect(small.find('[role="switch"]').classes()).toContain('w-8');
    expect(large.find('[role="switch"]').classes()).toContain('w-12');
  });

  it('merges consumer class with variant classes without dropping either', () => {
    const wrapper = mount(Switch, { attrs: { class: 'custom-class' } });
    const classes = wrapper.find('[role="switch"]').classes();
    expect(classes).toContain('custom-class');
    expect(classes).toEqual(
      expect.arrayContaining(switchVariants().split(' ')),
    );
  });

  it('renders the hidden form input when name is provided', () => {
    const named = mount(Switch, {
      props: { name: 'notifications' },
      attrs: { id: 'notif-switch' },
    });
    const hidden = named.find('input[type="checkbox"][name="notifications"]');
    expect(hidden.exists()).toBe(true);
    // Không name → không hidden input (không markup thừa).
    const unnamed = mount(Switch);
    expect(unnamed.find('input[type="checkbox"]').exists()).toBe(false);
  });

  it('forwards native attributes to the switch root', () => {
    const wrapper = mount(Switch, {
      attrs: { id: 'airplane-mode', 'data-testid': 'airplane' },
    });
    const root = wrapper.find('[role="switch"]');
    expect(root.attributes('id')).toBe('airplane-mode');
    expect(root.attributes('data-testid')).toBe('airplane');
  });

  it('disables interaction via the disabled prop', async () => {
    const wrapper = mount(Switch, { props: { disabled: true } });
    const root = wrapper.find('[role="switch"]');
    expect(root.attributes('data-disabled')).toBeDefined();
    await root.trigger('click');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
  });

  it('plays the toggle sound when clicked', async () => {
    const wrapper = mount(Switch);
    await wrapper.find('[role="switch"]').trigger('click');
    expect(playSound).toHaveBeenCalledWith('toggle');
  });

  it('runs a consumer onClick alongside the sound handler', async () => {
    const onClick = vi.fn();
    const wrapper = mount(Switch, { attrs: { onClick } });
    await wrapper.find('[role="switch"]').trigger('click');
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(playSound).toHaveBeenCalledWith('toggle');
  });
});
