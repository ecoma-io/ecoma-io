import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { playSound } from '@workspace/ui-foundation';
import { Button, buttonVariants } from '../index';

vi.mock('@workspace/ui-foundation', () => ({ playSound: vi.fn() }));

describe('Button', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders a native button element', () => {
    const wrapper = mount(Button);
    expect(wrapper.find('button').exists()).toBe(true);
    expect(wrapper.find('div').exists()).toBe(false);
  });

  it('defaults type to button instead of the native submit', () => {
    const wrapper = mount(Button);
    expect(wrapper.attributes('type')).toBe('button');
  });

  it('allows explicit submit type', () => {
    const wrapper = mount(Button, { props: { type: 'submit' } });
    expect(wrapper.attributes('type')).toBe('submit');
  });

  it('forwards native attributes to the root element', () => {
    const wrapper = mount(Button, {
      attrs: {
        disabled: true,
        'aria-label': 'Close dialog',
        'data-testid': 'close',
        form: 'checkout',
      },
    });
    expect(wrapper.attributes('disabled')).toBeDefined();
    expect(wrapper.attributes('aria-label')).toBe('Close dialog');
    expect(wrapper.attributes('data-testid')).toBe('close');
    expect(wrapper.attributes('form')).toBe('checkout');
  });

  it('does not swallow click events', async () => {
    const wrapper = mount(Button);
    await wrapper.trigger('click');
    expect(wrapper.emitted('click')).toHaveLength(1);
  });

  it('plays the click sound preset on activation', async () => {
    const wrapper = mount(Button);
    await wrapper.trigger('click');
    expect(vi.mocked(playSound)).toHaveBeenCalledWith('click');
    expect(vi.mocked(playSound)).toHaveBeenCalledTimes(1);
  });

  it('runs the consumer click handler alongside the sound', async () => {
    const consumer = vi.fn();
    const wrapper = mount(Button, { attrs: { onClick: consumer } });
    await wrapper.trigger('click');
    expect(consumer).toHaveBeenCalledTimes(1);
    expect(wrapper.emitted('click')).toHaveLength(1);
    expect(vi.mocked(playSound)).toHaveBeenCalledTimes(1);
  });

  it('announces the busy state and shows the spinner when loading', () => {
    const wrapper = mount(Button, { props: { loading: true } });
    expect(wrapper.attributes('aria-busy')).toBe('true');
    const spinner = wrapper.find('svg');
    expect(spinner.exists()).toBe(true);
    expect(spinner.attributes('aria-hidden')).toBe('true');
    expect(spinner.classes()).toContain('motion-safe:animate-ecoma-loader');
  });

  it('omits the busy state and the spinner when not loading', () => {
    const wrapper = mount(Button);
    expect(wrapper.attributes('aria-busy')).toBeUndefined();
    expect(wrapper.find('svg').exists()).toBe(false);
  });

  it('stays enabled while loading', () => {
    const wrapper = mount(Button, { props: { loading: true } });
    expect(wrapper.attributes('disabled')).toBeUndefined();
  });

  it('blocks the consumer click and the sound while loading', async () => {
    const consumer = vi.fn();
    const wrapper = mount(Button, {
      props: { loading: true },
      attrs: { onClick: consumer },
    });
    await wrapper.trigger('click');
    expect(consumer).not.toHaveBeenCalled();
    expect(vi.mocked(playSound)).not.toHaveBeenCalled();
  });

  it('renders default slot content', () => {
    const wrapper = mount(Button, { slots: { default: 'Đăng nhập' } });
    expect(wrapper.text()).toContain('Đăng nhập');
  });

  it('renders icon and text together in the default slot', () => {
    const wrapper = mount(Button, {
      slots: {
        default: '<span aria-hidden="true">+</span><span>Thêm</span>',
      },
    });
    expect(wrapper.find('span[aria-hidden="true"]').exists()).toBe(true);
    expect(wrapper.text()).toContain('Thêm');
  });

  it('merges external class with variant classes', () => {
    const wrapper = mount(Button, { attrs: { class: 'w-full uppercase' } });
    const classes = wrapper.classes();
    expect(classes).toContain('w-full');
    expect(classes).toContain('bg-primary');
    expect(classes).toContain('rounded-md');
  });

  it.each(['secondary', 'destructive', 'outline', 'ghost', 'link'] as const)(
    'applies the %s variant classes',
    (variant) => {
      const wrapper = mount(Button, { props: { variant } });
      for (const cls of buttonVariants({ variant }).split(' ')) {
        expect(wrapper.classes()).toContain(cls);
      }
    },
  );

  it.each(['sm', 'lg', 'icon', 'icon-sm', 'icon-lg'] as const)(
    'applies the %s size classes',
    (size) => {
      const wrapper = mount(Button, { props: { size } });
      for (const cls of buttonVariants({ size }).split(' ')) {
        expect(wrapper.classes()).toContain(cls);
      }
    },
  );

  it('supports accessible naming for icon-only usage', () => {
    const wrapper = mount(Button, {
      props: { size: 'icon' },
      attrs: { 'aria-label': 'Add item' },
    });
    expect(wrapper.attributes('aria-label')).toBe('Add item');
  });
});
