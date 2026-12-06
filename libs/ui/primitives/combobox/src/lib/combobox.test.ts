import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { defineComponent, nextTick, ref } from 'vue';

import {
  Combobox,
  comboboxAnchorVariants,
  comboboxContentVariants,
  comboboxInputVariants,
  comboboxItemVariants,
  comboboxTriggerVariants,
} from './index';

// Mount có portal teleport ra body: unmount tự động sau mỗi test để panel
// của test trước không rò rỉ vào document của test sau.
enableAutoUnmount(afterEach);

const ComboboxFixture = defineComponent({
  components: { Combobox },
  setup() {
    const open = ref(false);
    const selected = ref<string>();
    return { open, selected };
  },
  template: `
    <div>
      <Combobox
        v-model:open="open"
        v-model="selected"
        data-testid="combo"
        placeholder="Chọn kênh"
        :items="[
          { value: 'email', label: 'Email' },
          { value: 'sms', label: 'SMS', disabled: true },
          { value: 'push', label: 'Push notification' },
        ]"
      />
    </div>
  `,
});

// Mở qua controlled open model: click/focus synthetic trong happy-dom
// không kích hoạt openOnClick/openOnFocus của reka (coverage tương tác mở
// nằm ở browser stories).
async function openMenu(wrapper: ReturnType<typeof mount>) {
  (wrapper.vm as unknown as { open: boolean }).open = true;
  await nextTick();
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe('Combobox composition', () => {
  it('renders the input with combobox role and placeholder', () => {
    const wrapper = mount(ComboboxFixture);

    const input = wrapper.find('[role="combobox"]');
    expect(input.exists()).toBe(true);
    expect(input.attributes('placeholder')).toBe('Chọn kênh');
    expect(input.attributes('aria-expanded')).toBe('false');
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });

  it('opens the listbox with option roles via controlled open model', async () => {
    const wrapper = mount(ComboboxFixture);
    await openMenu(wrapper);

    expect(wrapper.find('[role="combobox"]').attributes('aria-expanded')).toBe(
      'true',
    );

    // Panel render qua Portal, NẤNG NGOÀI wrapper component.
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false);
    const listbox = document.querySelector('[role="listbox"]');
    expect(listbox).not.toBeNull();
    const options = document.querySelectorAll('[role="option"]');
    expect(options).toHaveLength(3);
    const sms = Array.from(options).find((option) =>
      option.textContent.includes('SMS'),
    );
    expect(sms?.getAttribute('aria-disabled')).toBe('true');
    expect(sms?.getAttribute('data-disabled')).toBe('');
  });

  it('filters options by typed text', async () => {
    const wrapper = mount(ComboboxFixture);
    await openMenu(wrapper);

    const input = wrapper.find<HTMLInputElement>('[role="combobox"]');
    input.element.value = 'push';
    await input.trigger('input');
    await nextTick();
    await nextTick();

    const options = Array.from(document.querySelectorAll('[role="option"]'));
    expect(options).toHaveLength(1);
    expect(options[0]?.textContent).toContain('Push notification');
  });

  it('shows the empty block when nothing matches', async () => {
    const wrapper = mount(ComboboxFixture);
    await openMenu(wrapper);

    const input = wrapper.find<HTMLInputElement>('[role="combobox"]');
    input.element.value = 'zzz';
    await input.trigger('input');
    await nextTick();
    await nextTick();

    // ComboboxEmpty của reka cứng role="option" (để listbox không rỗng);
    // option THẬT phải biến mất hết, chỉ còn khối empty.
    const remaining = Array.from(document.querySelectorAll('[role="option"]'));
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.textContent).toContain('No results found');
  });

  it('updates the model on option select and closes', async () => {
    const wrapper = mount(ComboboxFixture);
    await openMenu(wrapper);

    const option = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]'),
    ).find((item) => item.textContent.includes('Push notification'));
    expect(option).toBeDefined();
    option?.click();
    // reka set model nội bộ sync nhưng emit qua useVModel passive flush ở
    // microtask; chờ một tick trước khi assert.
    await nextTick();

    expect((wrapper.vm as unknown as { selected: string }).selected).toBe(
      'push',
    );
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });

  it('applies the variant class contracts to each part', async () => {
    const wrapper = mount(ComboboxFixture);
    await openMenu(wrapper);

    const anchor = wrapper.find('[role="combobox"]').element.parentElement;
    const anchorClasses =
      (anchor as HTMLElement | undefined)?.className.split(' ') ?? [];
    for (const cls of comboboxAnchorVariants().split(' ')) {
      expect(anchorClasses).toContain(cls);
    }
    expect(comboboxAnchorVariants()).toContain('focus-within:outline-ring');

    const input = wrapper.find('[role="combobox"]');
    const inputClasses = input.classes();
    for (const cls of comboboxInputVariants().split(' ')) {
      expect(inputClasses).toContain(cls);
    }

    const chevron = wrapper.find('svg');
    const chevronClasses = chevron.classes();
    expect(chevronClasses).toContain('rotate-180');
    expect(chevronClasses).toContain('transition-transform');
    expect(comboboxTriggerVariants()).toContain('duration-micro');
    const triggerClasses =
      chevron.element.parentElement?.className.split(' ') ?? [];
    for (const cls of comboboxTriggerVariants().split(' ')) {
      expect(triggerClasses).toContain(cls);
    }

    expect(comboboxContentVariants()).toContain(
      'motion-safe:data-[state=open]:animate-ecoma-fade-in',
    );
    const listbox = document.querySelector('[role="listbox"]') as HTMLElement;
    const contentClasses = listbox.className.split(' ');
    for (const cls of comboboxContentVariants().split(' ')) {
      expect(contentClasses).toContain(cls);
    }

    const item = document.querySelector('[role="option"]') as HTMLElement;
    const itemClasses = item.className.split(' ');
    for (const cls of comboboxItemVariants().split(' ')) {
      expect(itemClasses).toContain(cls);
    }
    expect(comboboxItemVariants()).toContain('data-[highlighted]:bg-accent');
    expect(comboboxItemVariants()).toContain(
      'data-[state=checked]:font-medium',
    );
    expect(comboboxItemVariants()).toContain('data-[disabled]:opacity-50');
  });
});
