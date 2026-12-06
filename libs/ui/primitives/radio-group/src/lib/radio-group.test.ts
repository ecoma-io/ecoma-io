import { mount } from '@vue/test-utils';
import { playSound } from '@workspace/ui-foundation';
import { h } from 'vue';
import { describe, expect, it, vi } from 'vitest';

import { RadioGroup, RadioGroupItem, radioGroupItemVariants } from '../index';

vi.mock('@workspace/ui-foundation', () => ({ playSound: vi.fn() }));

const mountGroup = (extraRoot?: Record<string, unknown>) =>
  mount(RadioGroup, {
    props: { 'aria-label': 'Chọn phương án', ...extraRoot },
    slots: {
      default: () => [
        h(RadioGroupItem, { value: 'a', 'aria-label': 'Phương án A' }),
        h(RadioGroupItem, { value: 'b', 'aria-label': 'Phương án B' }),
      ],
    },
  });

// Guard ra khỏi test body (vitest/no-conditional-in-test chỉ quét thân `it`).
const requireDefined = <T>(value: T | null | undefined, missing: string): T => {
  if (value === null || value === undefined) {
    throw new Error(missing);
  }
  return value;
};

describe('RadioGroup', () => {
  it('renders role=radiogroup with role=radio items', () => {
    const wrapper = mountGroup();
    expect(wrapper.find('[role="radiogroup"]').exists()).toBe(true);
    const items = wrapper.findAll('[role="radio"]');
    expect(items).toHaveLength(2);
  });

  it('checks an item on click and emits update:modelValue', async () => {
    const wrapper = mountGroup();
    const first = requireDefined(
      wrapper.findAll('[role="radio"]')[0],
      'group must render at least one radio item',
    );
    await first.trigger('click');
    expect(first.attributes('aria-checked')).toBe('true');
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['a']);
  });

  it('reflects a controlled modelValue as the checked item', () => {
    const wrapper = mountGroup({ modelValue: 'b' });
    const items = wrapper.findAll('[role="radio"]');
    expect(items[0]?.attributes('aria-checked')).toBe('false');
    expect(items[1]?.attributes('aria-checked')).toBe('true');
  });

  it('applies the default size variant classes to items', () => {
    const wrapper = mountGroup();
    const item = wrapper.findAll('[role="radio"]')[0];
    expect(item?.classes()).toEqual(
      expect.arrayContaining(radioGroupItemVariants().split(' ')),
    );
  });

  it('renders the hidden form input when name is provided', () => {
    const named = mount(RadioGroup, {
      props: { name: 'plan' },
      slots: {
        default: () => [
          h(RadioGroupItem, { value: 'a', 'aria-label': 'Phương án A' }),
        ],
      },
    });
    // reka-ui render hidden input KHÔNG kèm type="radio" (chỉ name/value).
    expect(named.find('input[name="plan"]').exists()).toBe(true);
  });

  it('disables the whole group via the disabled prop', async () => {
    const wrapper = mountGroup({ disabled: true });
    const first = wrapper.findAll('[role="radio"]')[0];
    await first?.trigger('click');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    expect(
      wrapper.find('[role="radiogroup"]').attributes('data-disabled'),
    ).toBeDefined();
  });

  it('plays the check sound preset when an item is clicked', async () => {
    const wrapper = mountGroup();
    const first = requireDefined(
      wrapper.findAll('[role="radio"]')[0],
      'group must render at least one radio item',
    );
    await first.trigger('click');
    expect(vi.mocked(playSound)).toHaveBeenCalledWith('check');
    expect(vi.mocked(playSound)).toHaveBeenCalledTimes(1);
  });

  it('runs a consumer-provided onClick on the item alongside the sound', async () => {
    const consumer = vi.fn();
    const wrapper = mount(RadioGroup, {
      props: { 'aria-label': 'Chọn phương án' },
      slots: {
        default: () => [
          h(RadioGroupItem, {
            value: 'a',
            'aria-label': 'Phương án A',
            onClick: consumer,
          }),
        ],
      },
    });
    const first = requireDefined(
      wrapper.findAll('[role="radio"]')[0],
      'group must render at least one radio item',
    );
    await first.trigger('click');
    expect(consumer).toHaveBeenCalledTimes(1);
    expect(vi.mocked(playSound)).toHaveBeenCalledTimes(1);
  });

  it('forwards native attributes to the group root', () => {
    const wrapper = mountGroup({ id: 'plan-group', 'data-testid': 'group' });
    const root = wrapper.find('[role="radiogroup"]');
    expect(root.attributes('id')).toBe('plan-group');
    expect(root.attributes('data-testid')).toBe('group');
  });
});
