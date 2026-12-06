import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { playSound } from '@workspace/ui-foundation';

vi.mock('@workspace/ui-foundation', () => ({ playSound: vi.fn() }));

// Mount có attachTo + portal teleport ra body: unmount tự động sau mỗi test
// để các mount không đụng DOM của nhau.
enableAutoUnmount(afterEach);

import { h } from 'vue';

import { Select, selectTriggerVariants } from '../index';
import type { SelectProps } from '../index';

const baseItems: SelectProps['items'] = [
  { value: 'email', label: 'Email' },
  { value: 'sms', label: 'SMS' },
];

const mountSelect = (extra?: Record<string, unknown>) =>
  mount(Select, {
    props: { items: baseItems, 'aria-label': 'Kênh liên hệ', ...extra },
    attachTo: document.body,
  });

const openListbox = async (wrapper: ReturnType<typeof mountSelect>) => {
  // reka-ui mở listbox qua keyboard activation (Enter/Space/ArrowDown);
  // synthetic click trong happy-dom không kích hoạt onTriggerClick.
  await wrapper.find('[role="combobox"]').trigger('keydown', { key: 'Enter' });
  await new Promise((resolve) => {
    setTimeout(resolve, 20);
  });
};

// Guard ra khỏi test body (vitest/no-conditional-in-test chỉ quét thân `it`).
const requireDefined = <T>(value: T | null | undefined, missing: string): T => {
  if (value === null || value === undefined) {
    throw new Error(missing);
  }
  return value;
};

// Listbox teleport ra body: khoanh vùng qua aria-controls của trigger để
// không đụng listbox của mount test khác còn sót trong document.
const listboxOf = (wrapper: ReturnType<typeof mountSelect>) => {
  const controls = wrapper
    .find('[role="combobox"]')
    .attributes('aria-controls');
  if (!controls) {
    throw new Error('open listbox must be referenced by aria-controls');
  }
  return document.getElementById(controls);
};

// Bubble select của reka-ui chỉ tồn tại bền vững khi control nằm trong <form>
// thật (useFormControl kiểm closest("form")), mount qua form wrapper.
const mountSelectInForm = (extra?: Record<string, unknown>) =>
  mount(
    {
      setup() {
        return () =>
          h('form', { id: 'f' }, [
            h(Select, {
              items: baseItems,
              'aria-label': 'Kênh liên hệ',
              ...extra,
            }),
          ]);
      },
    },
    { attachTo: document.body },
  );

describe('Select', () => {
  it('renders role=combobox on the trigger button', () => {
    const wrapper = mountSelect();
    const trigger = wrapper.find('[role="combobox"]');
    expect(trigger.exists()).toBe(true);
    expect(trigger.element.tagName).toBe('BUTTON');
    expect(trigger.attributes('aria-expanded')).toBe('false');
  });

  it('shows the placeholder before a value is chosen', () => {
    const wrapper = mountSelect({ placeholder: 'Chọn kênh' });
    const trigger = wrapper.find('[role="combobox"]');
    expect(trigger.text()).toContain('Chọn kênh');
    expect(trigger.attributes('data-placeholder')).toBeDefined();
  });

  it('opens the listbox and selects an item on keyboard activation', async () => {
    const wrapper = mountSelect({ placeholder: 'Chọn kênh' });
    await openListbox(wrapper);
    const listbox = listboxOf(wrapper);
    expect(listbox).not.toBeNull();
    const options = listbox?.querySelectorAll('[role="option"]');
    expect(options?.length).toBe(2);
    // dispatchEvent của DOM trả boolean đồng bộ (không phải Promise), tick
    // chờ reka-ui nằm ở setTimeout bên dưới, không cần await.
    options?.[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['email']);
  });

  it('reflects a controlled modelValue in the hidden bubble select', async () => {
    // reka-ui đồng bộ giá trị qua native <select> ẩn (bubble select), source
    // of truth cho form; options chỉ đăng ký khi listbox từng mở nên phải mở
    // trước khi assert giá trị đồng bộ.
    mountSelectInForm({ modelValue: 'sms', name: 'channel' });
    const trigger = requireDefined(
      document.querySelector('[role="combobox"]'),
      'form mount must render a combobox trigger',
    );
    trigger.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    const hidden = requireDefined(
      document.querySelector<HTMLSelectElement>('select[name="channel"]'),
      'form mount must render the hidden bubble select',
    );
    expect(hidden.value).toBe('sms');
  });

  it('applies the default size variant classes to the trigger', () => {
    const wrapper = mountSelect();
    expect(wrapper.find('[role="combobox"]').classes()).toEqual(
      expect.arrayContaining(selectTriggerVariants().split(' ')),
    );
  });

  it('renders the hidden bubble select when inside a form with a name', () => {
    mountSelectInForm({ name: 'channel' });
    expect(document.querySelector('select[name="channel"]')).not.toBeNull();
  });

  it('disables the trigger via the disabled prop', async () => {
    const wrapper = mountSelect({ disabled: true });
    const trigger = wrapper.find('[role="combobox"]');
    expect(trigger.attributes('data-disabled')).toBeDefined();
    await trigger.trigger('keydown', { key: 'Enter' });
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });

  it('forwards consumer attributes to the trigger element', () => {
    const wrapper = mountSelect({ id: 'channel-select', 'data-testid': 'ch' });
    const trigger = wrapper.find('[role="combobox"]');
    expect(trigger.attributes('id')).toBe('channel-select');
    expect(trigger.attributes('data-testid')).toBe('ch');
  });

  it('plays the click preset when the trigger is clicked', async () => {
    const wrapper = mountSelect();
    // @click của template là listener thường trên element: synthetic click
    // vẫn kích hoạt nó (reka tự mở listbox qua keydown, không liên quan).
    await wrapper.find('[role="combobox"]').trigger('click');
    // LastCalledWith: mock dùng chung giữa các test, call này là mới nhất.
    expect(vi.mocked(playSound)).toHaveBeenLastCalledWith('click');
  });

  it('plays the select preset when an item is clicked', async () => {
    const wrapper = mountSelect();
    await openListbox(wrapper);
    const options = listboxOf(wrapper)?.querySelectorAll('[role="option"]');
    options?.[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(vi.mocked(playSound)).toHaveBeenLastCalledWith('select');
  });

  it('runs the consumer click handler alongside the sound on the trigger', async () => {
    const consumer = vi.fn();
    const wrapper = mountSelect({ onClick: consumer });
    await wrapper.find('[role="combobox"]').trigger('click');
    // onClick của consumer (qua $attrs) và @click nội tại được Vue merge: cả
    // hai cùng chạy trên cùng element trigger.
    expect(consumer).toHaveBeenCalledTimes(1);
    expect(vi.mocked(playSound)).toHaveBeenCalledWith('click');
  });

  it('disables individual items', async () => {
    const wrapper = mount(Select, {
      props: {
        items: [
          { value: 'a', label: 'A' },
          { value: 'b', label: 'B', disabled: true },
        ],
        'aria-label': 'Kênh',
      },
      attachTo: document.body,
    });
    await openListbox(wrapper);
    const listbox = listboxOf(wrapper);
    const options = listbox?.querySelectorAll('[role="option"]');
    expect(options?.[1]?.getAttribute('aria-disabled')).toBe('true');
  });
});
