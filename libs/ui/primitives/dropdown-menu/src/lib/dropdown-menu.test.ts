import { mount, enableAutoUnmount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { defineComponent, ref } from 'vue';

import {
  DropdownMenu,
  dropdownMenuContentVariants,
  dropdownMenuItemVariants,
  dropdownMenuTriggerVariants,
} from './index';

// Mount có portal teleport ra body: unmount tự động sau mỗi test để panel
// của test trước không rò rỉ vào document của test sau.
enableAutoUnmount(afterEach);

const MenuFixture = defineComponent({
  components: { DropdownMenu },
  setup() {
    const open = ref(false);
    const selected = ref<string>();
    return { open, selected };
  },
  template: `
    <div>
      <DropdownMenu
        v-model:open="open"
        v-model="selected"
        label="Hành động"
        data-testid="menu"
        :items="[
          { value: 'rename', label: 'Đổi tên' },
          { value: 'duplicate', label: 'Nhân bản' },
          { value: 'archive', label: 'Lưu trữ', disabled: true },
        ]"
      />
    </div>
  `,
});

describe('DropdownMenu composition', () => {
  it('renders the trigger with menu semantics and label', () => {
    const wrapper = mount(MenuFixture);

    const trigger = wrapper.find('[aria-haspopup="menu"]');
    expect(trigger.exists()).toBe(true);
    expect(trigger.text()).toBe('Hành động');
    expect(trigger.attributes('aria-expanded')).toBe('false');
    expect(trigger.attributes('data-state')).toBe('closed');
    expect(trigger.attributes('aria-controls')).toBeUndefined();
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it('opens the menu via controlled open model', async () => {
    const wrapper = mount(MenuFixture);

    // MỘT click mở menu (toggle); flush một tick để portal mount.
    await wrapper.find('[aria-haspopup="menu"]').trigger('click');
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });

    const trigger = wrapper.find('[aria-haspopup="menu"]');
    expect(trigger.attributes('data-state')).toBe('open');
    expect(trigger.attributes('aria-expanded')).toBe('true');

    const menu = document.querySelector('[role="menu"]');
    expect(menu).not.toBeNull();
    // Panel render qua Portal, NẤNG NGOÀI wrapper component.
    expect(wrapper.find('[role="menu"]').exists()).toBe(false);
  });

  it('wires items with menuitem roles and disabled state', async () => {
    const wrapper = mount(MenuFixture);
    await wrapper.find('[aria-haspopup="menu"]').trigger('click');
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });

    const items = Array.from(
      document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    );
    expect(items).toHaveLength(3);
    expect(items[0]?.textContent).toContain('Đổi tên');
    // Mục disabled KHÔNG mang native disabled (reka render div menuitem):
    // flag bằng aria-disabled + data-disabled; bàn phím/hover bỏ qua.
    const disabled = items.find((item) => item.textContent.includes('Lưu trữ'));
    expect(disabled?.getAttribute('aria-disabled')).toBe('true');
    expect(disabled?.getAttribute('data-disabled')).toBe('');
    const enabled = items.find((item) => item.textContent.includes('Đổi tên'));
    expect(enabled?.getAttribute('aria-disabled')).toBeNull();
  });

  it('updates the model and closes the menu on item select', async () => {
    const wrapper = mount(MenuFixture);
    await wrapper.find('[aria-haspopup="menu"]').trigger('click');
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });

    const items = Array.from(
      document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    );
    const rename = items.find((item) => item.textContent.includes('Đổi tên'));
    expect(rename).toBeDefined();
    rename?.click();

    expect((wrapper.vm as unknown as { selected: string }).selected).toBe(
      'rename',
    );
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it('applies the variant class contracts to each part', async () => {
    const wrapper = mount(MenuFixture);
    await wrapper.find('[aria-haspopup="menu"]').trigger('click');

    const trigger = wrapper.find('[aria-haspopup="menu"]');
    const triggerClasses = trigger.classes();
    for (const cls of dropdownMenuTriggerVariants().split(' ')) {
      expect(triggerClasses).toContain(cls);
    }
    expect(dropdownMenuTriggerVariants()).toContain('duration-micro');
    expect(dropdownMenuTriggerVariants()).toContain(
      'motion-reduce:transition-none',
    );
    expect(dropdownMenuTriggerVariants()).toContain(
      'data-[state=open]:bg-accent',
    );

    expect(dropdownMenuContentVariants()).toContain(
      'motion-safe:data-[state=open]:animate-ecoma-fade-in',
    );
    const menu = document.querySelector('[role="menu"]');
    expect(menu).not.toBeNull();
    const contentClasses = (menu as HTMLElement).className.split(' ');
    for (const cls of dropdownMenuContentVariants().split(' ')) {
      expect(contentClasses).toContain(cls);
    }

    const item = document.querySelector('[role="menuitem"]') as HTMLElement;
    const itemClasses = item.className.split(' ');
    for (const cls of dropdownMenuItemVariants().split(' ')) {
      expect(itemClasses).toContain(cls);
    }
    expect(dropdownMenuItemVariants()).toContain(
      'data-[highlighted]:bg-accent',
    );
    expect(dropdownMenuItemVariants()).toContain('data-[disabled]:opacity-50');
  });
});
