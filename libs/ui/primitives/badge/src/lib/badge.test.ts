import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import { Badge, badgeVariants } from '../index';

describe('Badge', () => {
  it('renders a non-interactive span element', () => {
    const wrapper = mount(Badge, { slots: { default: 'Mới' } });
    expect(wrapper.find('span').exists()).toBe(true);
    expect(wrapper.find('span').text()).toBe('Mới');
    expect(wrapper.find('span').attributes('role')).toBeUndefined();
    expect(wrapper.find('span').attributes('tabindex')).toBeUndefined();
  });

  it('applies the default variant classes', () => {
    const wrapper = mount(Badge);
    expect(wrapper.find('span').classes()).toEqual(
      expect.arrayContaining(badgeVariants().split(' ')),
    );
  });

  it('merges consumer class with variant classes without dropping either', () => {
    const wrapper = mount(Badge, { attrs: { class: 'custom-class' } });
    const classes = wrapper.find('span').classes();
    expect(classes).toContain('custom-class');
    expect(classes).toEqual(expect.arrayContaining(badgeVariants().split(' ')));
  });

  it('distinguishes variants by class', () => {
    expect(badgeVariants({ variant: 'default' })).toContain('bg-primary');
    expect(badgeVariants({ variant: 'secondary' })).toContain('bg-secondary');
    expect(badgeVariants({ variant: 'destructive' })).toContain(
      'bg-destructive',
    );
    const outline = mount(Badge, { props: { variant: 'outline' } });
    expect(outline.find('span').classes()).toContain('text-foreground');
  });

  it('forwards native attributes to the span element', () => {
    const wrapper = mount(Badge, {
      attrs: { id: 'status', 'data-testid': 'status-badge' },
    });
    expect(wrapper.find('span').attributes('id')).toBe('status');
    expect(wrapper.find('span').attributes('data-testid')).toBe('status-badge');
  });
});
