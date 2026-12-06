// Stories tiêu thụ public API qua tên package đúng như một app thật,
// chứng minh consumer không cần chạm vào source path nội bộ.
//
// Tổ chức theo 5 nhóm accessibility v0.41.0  + nhóm F motion contract:
//   A. Variants & sizes            : layout chuẩn, dark (portal theme rule).
//   B. Semantic & accessible names : menu semantics, aria-expanded.
//   C. Keyboard & focus            : Enter mở, mũi tên highlight, Enter chọn.
//   D. Native behavior             : controlled open, disabled, v-model.
//   E. Accessibility edge cases    : item disabled bỏ qua, nhãn dài.
//   F. Motion contract             : fade-in portal, trigger transition.
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import {
  contrastRatio,
  darkThemeClassName,
  parseCssColor,
  relativeLuminance,
} from '@workspace/ui-foundation';
import { ref } from 'vue';

import { DropdownMenu } from '@workspace/ui-dropdown-menu';

const meta = {
  title: 'Primitives/DropdownMenu',
  component: DropdownMenu,
  tags: ['autodocs'],
} satisfies Meta<typeof DropdownMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

// Preset CDPSession.send của vitest/browser (chưa được khai báo kiểu).
type CdpLike = {
  send: (method: string, params: Record<string, unknown>) => Promise<unknown>;
};

const raf = () =>
  new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve(null);
    });
  });

// Normal hóa duration về ms để so với token var (Chrome serialize '0.15s').

// data-highlighted của reka cập nhật qua nextTick nội bộ, nên poll theo frame
// thay vì assert tức thời sau keydown (chống flake timing).
const expectHighlighted = async (item: HTMLElement | undefined) => {
  if (!item) {
    throw new Error('menuitem element missing');
  }
  for (let frameIndex = 0; frameIndex < 20; frameIndex += 1) {
    if (item.getAttribute('data-highlighted') === '') {
      break;
    }
    await raf();
  }
  await expect(item).toHaveAttribute('data-highlighted', '');
};

const ms = (raw: string) => {
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`Unparseable duration: ${raw}`);
  }
  return raw.endsWith('ms') ? value : value * 1000;
};

const ITEMS = [
  { value: 'rename', label: 'Đổi tên' },
  { value: 'duplicate', label: 'Nhân bản' },
  { value: 'archive', label: 'Lưu trữ' },
];

// items là prop kiểu mảng: khai báo trong setup; hằng module không truy
// cập được từ template runtime-compile.

// ─── A. Variants & sizes ─────────────────────────────────────────────────────

export const Default: Story = {
  args: { label: 'Hành động', items: ITEMS },
  render: () => ({
    components: { DropdownMenu },
    setup() {
      const items = [
        { value: 'rename', label: 'Đổi tên' },
        { value: 'duplicate', label: 'Nhân bản' },
        { value: 'archive', label: 'Lưu trữ' },
      ];
      return { items };
    },
    template: `
      <div class="bg-background text-foreground p-4">
        <DropdownMenu label="Hành động" :items="items" />
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: 'Hành động' });
    // Target size 2.5.8: trigger ≥24 CSS px cả hai chiều.
    const triggerRect = trigger.getBoundingClientRect();
    await expect(
      triggerRect.height >= 24,
      `trigger height ${triggerRect.height}`,
    ).toBe(true);
    await expect(
      triggerRect.width >= 24,
      `trigger width ${triggerRect.width}`,
    ).toBe(true);

    // Mở menu bằng click: panel portal ra body với đúng số mục.
    await userEvent.click(trigger);
    const menu = within(document.body).getByRole('menu');
    const items = within(menu).getAllByRole('menuitem');
    await expect(items).toHaveLength(3);
    for (const item of items) {
      const rect = item.getBoundingClientRect();
      await expect(rect.width >= 24, `item width ${rect.width}`).toBe(true);
      await expect(rect.height >= 24, `item height ${rect.height}`).toBe(true);
    }

    await expect(trigger).toHaveAttribute('data-state', 'open');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  },
};

export const DarkTheme: Story = {
  args: { label: 'Hành động', items: ITEMS },
  // Portal theme rule: menu mount dưới document.body; theme class phải ở
  // tổ tiên CỦA body (ở đây đặt trên wrapper trong story chỉ chứng minh
  // wrapper; nền menu dark qua html/body class do wrapper Storybook theme).
  render: () => ({
    components: { DropdownMenu },
    setup() {
      const items = [
        { value: 'rename', label: 'Đổi tên' },
        { value: 'duplicate', label: 'Nhân bản' },
        { value: 'archive', label: 'Lưu trữ' },
      ];
      return { items, darkThemeClassName };
    },
    template: `
      <div :class="[darkThemeClassName, 'bg-background', 'text-foreground', 'p-4']">
        <DropdownMenu label="Hành động dark" :items="items" />
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    // Guard chống wrapper hỏng: nền story phải thật sự là giá trị DARK.
    const wrapper = canvasElement.querySelector('div');
    if (!wrapper) {
      throw new Error('DarkTheme story must render a wrapper <div>');
    }
    const background = parseCssColor(getComputedStyle(wrapper).backgroundColor);
    if (!background) {
      throw new Error('DarkTheme wrapper background unparseable');
    }
    await expect(relativeLuminance(background) < 0.25).toBe(true);
  },
};

// ─── B. Semantic & accessible names ──────────────────────────────────────────

export const MenuSemantics: Story = {
  args: { label: 'Hành động', items: ITEMS },
  render: () => ({
    components: { DropdownMenu },
    setup() {
      const items = [
        { value: 'rename', label: 'Đổi tên' },
        { value: 'duplicate', label: 'Nhân bản' },
        { value: 'archive', label: 'Lưu trữ' },
      ];
      return { items };
    },
    template: `
      <div class="bg-background text-foreground p-4">
        <DropdownMenu label="Tuỳ chọn" :items="items" />
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: 'Tuỳ chọn' });
    // Trigger khai báo menu: aria-haspopup=menu; đóng → expanded=false.
    await expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(trigger);
    const body = within(document.body);
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(trigger).toHaveAttribute('aria-controls');
    await expect(body.getByRole('menu')).toBeDefined();
    await expect(body.getByRole('menuitem', { name: 'Đổi tên' })).toBeDefined();
    await expect(body.getByRole('menuitem', { name: 'Lưu trữ' })).toBeDefined();

    // Escape đóng: expanded quay về false, panel unmount.
    await userEvent.keyboard('{Escape}');
    for (let frameIndex = 0; frameIndex < 10; frameIndex += 1) {
      await raf();
      if (trigger.getAttribute('aria-expanded') === 'false') {
        break;
      }
    }
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(document.querySelector('[role="menu"]')).toBeNull();
  },
};

// ─── C. Keyboard & focus ─────────────────────────────────────────────────────

export const KeyboardNavigation: Story = {
  args: { label: 'Hành động', items: ITEMS },
  render: () => ({
    components: { DropdownMenu },
    setup() {
      const items = [
        { value: 'rename', label: 'Đổi tên' },
        { value: 'duplicate', label: 'Nhân bản' },
        { value: 'archive', label: 'Lưu trữ' },
      ];
      return { items };
    },
    template: `
      <div class="bg-background text-foreground p-4">
        <DropdownMenu label="Hành động" :items="items" />
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: 'Hành động' });

    // Tab chạm trigger: focus-visible ring 2px solid đạt 3:1 trên nền.
    await userEvent.tab();
    await expect(trigger).toHaveFocus();
    await new Promise((resolve) => {
      requestAnimationFrame(resolve);
    });
    const style = getComputedStyle(trigger);
    await expect(style.outlineStyle).toBe('solid');
    await expect(style.outlineWidth).toBe('2px');
    const ring = parseCssColor(style.outlineColor);
    const wrapper = canvasElement.querySelector('div');
    if (!wrapper) {
      throw new Error('KeyboardNavigation story must render a wrapper <div>');
    }
    const backdrop = parseCssColor(getComputedStyle(wrapper).backgroundColor);
    if (!ring || !backdrop) {
      throw new Error(
        `focus ring colors unparseable: ${style.outlineColor} / ${getComputedStyle(wrapper).backgroundColor}`,
      );
    }
    await expect(
      contrastRatio(ring, backdrop) >= 3,
      `focus ring contrast ${contrastRatio(ring, backdrop)} >= 3`,
    ).toBe(true);

    // Mở menu bằng CLICK: click-open của reka focus content (Enter-open có
    // timing focus bất định khi modal=false; path Enter được coverage ở
    // FadeInMotion). ArrowDown đầu tiên đẩy highlight vào mục đầu.
    const { userEvent: realUserEvent } = await import('vitest/browser');
    await realUserEvent.click(trigger);
    const body = within(document.body);
    const items = body.getAllByRole('menuitem');
    await expect(items).toHaveLength(3);
    await userEvent.keyboard('{ArrowDown}');
    await expectHighlighted(items[0]);

    // Mũi tên điều chuyển highlight. loop mặc định FALSE (reka/radix): mũi
    // tên DỪNG ở rìa thay vì bò vòng; ArrowUp ở mục đầu giữ nguyên vị trí.
    await userEvent.keyboard('{ArrowDown}');
    await expectHighlighted(items[1]);
    await userEvent.keyboard('{ArrowUp}');
    await expectHighlighted(items[0]);
    await userEvent.keyboard('{ArrowUp}');
    await expectHighlighted(items[0]);
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{ArrowDown}');
    await expectHighlighted(items[2]);
    await userEvent.keyboard('{ArrowDown}');
    await expectHighlighted(items[2]);

    // Enter kích hoạt mục đang highlight: menu đóng ngay.
    await userEvent.keyboard('{Enter}');
    for (let frameIndex = 0; frameIndex < 10; frameIndex += 1) {
      await raf();
      if (!document.querySelector('[role="menu"]')) {
        break;
      }
    }
    await expect(document.querySelector('[role="menu"]')).toBeNull();
    await expect(trigger).toHaveAttribute('data-state', 'closed');
  },
};

// ─── D. Native behavior ──────────────────────────────────────────────────────

export const ControlledOpen: Story = {
  args: { label: 'Hành động', items: ITEMS },
  // v-model:open: nút ngoài đóng menu programmatically, dashboard cần đóng
  // menu sau hành động async.
  render: () => ({
    components: { DropdownMenu },
    setup() {
      const items = [
        { value: 'rename', label: 'Đổi tên' },
        { value: 'duplicate', label: 'Nhân bản' },
        { value: 'archive', label: 'Lưu trữ' },
      ];
      const open = ref(false);
      return { items, open };
    },
    template: `
        <div class="flex items-center gap-3 p-4">
          <DropdownMenu
            v-model:open="open"
            label="Hành động"
            :items="items"
          />
          <button type="button" data-testid="force-close" @click="open = false">
            Đóng menu
          </button>
        </div>
      `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: 'Hành động' });
    await userEvent.click(trigger);
    await expect(document.querySelector('[role="menu"]')).not.toBeNull();

    await userEvent.click(canvas.getByTestId('force-close'));
    for (let frameIndex = 0; frameIndex < 10; frameIndex += 1) {
      await raf();
      if (!document.querySelector('[role="menu"]')) {
        break;
      }
    }
    await expect(document.querySelector('[role="menu"]')).toBeNull();
    await expect(trigger).toHaveAttribute('data-state', 'closed');
  },
};

export const DisabledTrigger: Story = {
  args: { label: 'Hành động', items: ITEMS },
  render: () => ({
    components: { DropdownMenu },
    setup() {
      const items = [
        { value: 'rename', label: 'Đổi tên' },
        { value: 'duplicate', label: 'Nhân bản' },
        { value: 'archive', label: 'Lưu trữ' },
      ];
      return { items };
    },
    template: `
      <div class="bg-background text-foreground p-4">
        <DropdownMenu label="Bị vô hiệu" :items="items" disabled />
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: 'Bị vô hiệu' });
    await expect(trigger).toBeDisabled();
    // Click/keyboard đều không mở menu.
    await userEvent.click(trigger);
    await expect(document.querySelector('[role="menu"]')).toBeNull();
    await userEvent.keyboard('{Enter}');
    await expect(document.querySelector('[role="menu"]')).toBeNull();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  },
};

export const ModelSelection: Story = {
  args: { label: 'Hành động', items: ITEMS },
  render: () => ({
    components: { DropdownMenu },
    setup() {
      const items = [
        { value: 'rename', label: 'Đổi tên' },
        { value: 'duplicate', label: 'Nhân bản' },
        { value: 'archive', label: 'Lưu trữ' },
      ];
      const selected = ref<string>();
      return { items, selected };
    },
    template: `
        <div class="bg-background text-foreground p-4">
          <DropdownMenu
            v-model="selected"
            label="Hành động"
            :items="items"
          />
          <p data-testid="selected-label">
            {{ selected ? 'Đã chọn: ' + selected : 'Chưa chọn' }}
          </p>
        </div>
      `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: 'Hành động' });
    await expect(canvas.getByTestId('selected-label').textContent).toBe(
      'Chưa chọn',
    );

    await userEvent.click(trigger);
    await userEvent.click(
      within(document.body).getByRole('menuitem', { name: 'Nhân bản' }),
    );
    for (let frameIndex = 0; frameIndex < 10; frameIndex += 1) {
      await raf();
      if (canvas.getByTestId('selected-label').textContent !== 'Chưa chọn') {
        break;
      }
    }
    await expect(canvas.getByTestId('selected-label').textContent).toBe(
      'Đã chọn: duplicate',
    );
    await expect(document.querySelector('[role="menu"]')).toBeNull();
  },
};

// ─── E. Accessibility edge cases ─────────────────────────────────────────────

export const DisabledItemSkipped: Story = {
  args: { label: 'Hành động', items: ITEMS },
  render: () => ({
    components: { DropdownMenu },
    template: `
      <div class="bg-background text-foreground p-4">
        <DropdownMenu
          label="Hành động"
          :items="[
            { value: 'rename', label: 'Đổi tên' },
            { value: 'archive', label: 'Lưu trữ', disabled: true },
            { value: 'delete', label: 'Xoá' },
          ]"
        />
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: 'Hành động' });
    await userEvent.click(trigger);
    const body = within(document.body);
    const archive = body.getByRole('menuitem', { name: 'Lưu trữ' });
    await expect(archive).toHaveAttribute('aria-disabled', 'true');
    await expect(archive).toHaveAttribute('data-disabled', '');

    // Điều hướng mũi tên NHẢY QUA mục disabled (rename → delete).
    await userEvent.keyboard('{ArrowDown}');
    const items = body.getAllByRole('menuitem');
    await expectHighlighted(items[0]);
    await userEvent.keyboard('{ArrowDown}');
    await expectHighlighted(items[2]);
    await expect(items[1]).not.toHaveAttribute('data-highlighted');
  },
};

export const LongItemLabels: Story = {
  args: { label: 'Hành động', items: ITEMS },
  render: () => ({
    components: { DropdownMenu },
    template: `
      <div class="bg-background text-foreground p-4">
        <DropdownMenu
          label="Hành động"
          :items="[
            { value: 'share', label: 'Chia sẻ liên kết chỉ đọc với người ngoài tổ chức' },
            { value: 'duplicate', label: 'Nhân bản' },
          ]"
        />
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: 'Hành động' });
    await userEvent.click(trigger);
    const body = within(document.body);
    // Nhãn localization dài: accessible name đầy đủ, không cắt cụt; panel
    // co giãn theo nội dung (min-w) mà không tràn màn hình.
    const share = body.getByRole('menuitem', {
      name: 'Chia sẻ liên kết chỉ đọc với người ngoài tổ chức',
    });
    const { width } = share.getBoundingClientRect();
    await expect(width <= window.innerWidth, `item width ${width}`).toBe(true);
  },
};

// ─── F. Motion contract ──────────────────────────────────────────────────────

// Panel fade-in ENTER-ONLY khi mở: name + duration + easing từ token var;
// đóng tức thời (không exit animation; Presence unmount vì class ngừng
// match data-state=closed); reduced motion thì menu vẫn mở/chọn được, không
// animation.
export const FadeInMotion: Story = {
  args: { label: 'Hành động', items: ITEMS },
  render: () => ({
    components: { DropdownMenu },
    setup() {
      const items = [
        { value: 'rename', label: 'Đổi tên' },
        { value: 'duplicate', label: 'Nhân bản' },
        { value: 'archive', label: 'Lưu trữ' },
      ];
      return { items };
    },
    template: `
      <div class="bg-background text-foreground p-4">
        <DropdownMenu label="Hành động" :items="items" />
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: 'Hành động' });

    // Mở bằng Enter (keyboard path): panel portal có fade-in theo token.
    await userEvent.tab();
    await expect(trigger).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    const menu = within(document.body).getByRole('menu');
    const styles = getComputedStyle(menu);
    await expect(styles.animationName).toBe('ecoma-fade-in');
    await expect(ms(styles.animationDuration)).toBe(
      ms(
        getComputedStyle(document.documentElement).getPropertyValue(
          '--ecoma-duration-standard',
        ),
      ),
    );
    await expect(styles.animationTimingFunction).toBe(
      getComputedStyle(document.documentElement).getPropertyValue(
        '--ecoma-ease-enter',
      ),
    );

    // Đóng bằng Escape: tức thời; panel biến mất trong vài frame, không
    // đợi exit animation (enter-only, chống kẹt unmountSuspended).
    await userEvent.keyboard('{Escape}');
    for (let frameIndex = 0; frameIndex < 10; frameIndex += 1) {
      await raf();
      if (!document.querySelector('[role="menu"]')) {
        break;
      }
    }
    await expect(document.querySelector('[role="menu"]')).toBeNull();

    // Reduced motion: animation none, luồng mở/chọn vẫn hoạt động tức thời.
    const { cdp } = await import('vitest/browser');
    const send = (cdp() as unknown as CdpLike).send.bind(cdp());
    const setMedia = (value: string) =>
      send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value }],
      });
    try {
      await setMedia('reduce');
      await raf();
      await userEvent.keyboard('{Enter}');
      const reducedMenu = within(document.body).getByRole('menu');
      await expect(getComputedStyle(reducedMenu).animationName).toBe('none');
      await userEvent.keyboard('{ArrowDown}');
      await userEvent.keyboard('{Enter}');
      for (let frameIndex = 0; frameIndex < 10; frameIndex += 1) {
        await raf();
        if (!document.querySelector('[role="menu"]')) {
          break;
        }
      }
      await expect(document.querySelector('[role="menu"]')).toBeNull();
      await expect(trigger).toHaveAttribute('data-state', 'closed');
    } finally {
      await setMedia('');
    }
  },
};

// Trigger transition-colors: property gồm màu, duration từ token micro;
// data-state=open đổi nền accent thật; reduced motion gỡ transition sạch.
export const TriggerColorTransition: Story = {
  args: { label: 'Hành động', items: ITEMS },
  render: () => ({
    components: { DropdownMenu },
    setup() {
      const items = [
        { value: 'rename', label: 'Đổi tên' },
        { value: 'duplicate', label: 'Nhân bản' },
        { value: 'archive', label: 'Lưu trữ' },
      ];
      return { items };
    },
    template: `
      <div class="bg-background text-foreground p-4">
        <DropdownMenu label="Hành động" :items="items" />
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: 'Hành động' });
    const style = getComputedStyle(trigger);

    await expect(style.transitionProperty).toContain('color');
    await expect(style.transitionProperty).toContain('background-color');
    const durations = style.transitionDuration.split(',').map((d) => d.trim());
    for (const duration of durations) {
      await expect(ms(duration)).toBe(
        ms(
          getComputedStyle(document.documentElement).getPropertyValue(
            '--ecoma-duration-micro',
          ),
        ),
      );
    }

    const before = style.backgroundColor;
    await userEvent.click(trigger);
    await expect(trigger).toHaveAttribute('data-state', 'open');
    await expect(getComputedStyle(trigger).backgroundColor).not.toBe(before);

    // Reduced motion: transition gỡ sạch, property none.
    const { cdp } = await import('vitest/browser');
    const send = (cdp() as unknown as CdpLike).send.bind(cdp());
    const setMedia = (value: string) =>
      send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value }],
      });
    try {
      await setMedia('reduce');
      await raf();
      const reduced = getComputedStyle(trigger);
      await expect(reduced.transitionProperty).toBe('none');
    } finally {
      await setMedia('');
    }
  },
};
