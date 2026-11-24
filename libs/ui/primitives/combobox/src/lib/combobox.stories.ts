// Stories tiêu thụ public API qua tên package đúng như một app thật,
// chứng minh consumer không cần chạm vào source path nội bộ.
//
// Tổ chức theo 5 nhóm accessibility (quy chuẩn trong
// storybook/docs/accessibility.md) + nhóm F motion contract:
//   A. Variants & sizes            : layout chuẩn, dark (portal theme rule).
//   B. Semantic & accessible names : combobox/input/listbox/option wiring.
//   C. Keyboard & focus            : gõ lọc, mũi tên highlight, Enter chọn.
//   D. Native behavior             : controlled open, disabled, v-model.
//   E. Accessibility edge cases    : empty state, mục disabled, nhãn dài.
//   F. Motion contract             : fade-in portal, chevron rotate.
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import {
  compositeOver,
  contrastRatio,
  darkThemeClassName,
  parseCssColor,
  relativeLuminance,
} from '@ecoma-io/ui-foundation';
import { ref } from 'vue';

import { Combobox } from '@ecoma-io/ui-combobox';

const meta = {
  title: 'Primitives/Combobox',
  component: Combobox,
  tags: ['autodocs'],
  // items là prop bắt buộc của component nên StoryObj yêu cầu args đủ;
  // render của từng story tự dựng Combobox; args chỉ thoả kiểu, không chạy.
  args: {
    items: [
      { value: 'email', label: 'Email' },
      { value: 'sms', label: 'SMS' },
      { value: 'push', label: 'Push notification' },
    ],
  },
} satisfies Meta<typeof Combobox>;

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
const ms = (raw: string) => {
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`Unparseable duration: ${raw}`);
  }
  return raw.endsWith('ms') ? value : value * 1000;
};

// data-highlighted của reka cập nhật qua nextTick nội bộ, nên poll theo frame
// thay vì assert tức thời sau keydown (chống flake timing).
const expectHighlighted = async (item: HTMLElement | undefined) => {
  if (!item) {
    throw new Error('option element missing');
  }
  for (let frameIndex = 0; frameIndex < 20; frameIndex += 1) {
    if (item.getAttribute('data-highlighted') === '') {
      break;
    }
    await raf();
  }
  await expect(item).toHaveAttribute('data-highlighted', '');
};

// Poll listbox xuất hiện sau khi mở (Presence mount lệch vài frame sau click).
const waitListbox = async () => {
  for (let frameIndex = 0; frameIndex < 20; frameIndex += 1) {
    if (document.querySelector('[role="listbox"]')) {
      return;
    }
    await raf();
  }
  throw new Error('listbox did not open within 20 frames');
};

// Đợi CDP emulation reduced-motion có hiệu lực thật (media query match)
// trước khi assert; 1 raf không đủ đảm bảo restyle.
const waitReducedMotion = async () => {
  for (let frameIndex = 0; frameIndex < 20; frameIndex += 1) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    await raf();
  }
  throw new Error('reduced-motion emulation did not apply within 20 frames');
};

// ─── A. Variants & sizes ─────────────────────────────────────────────────────

export const Default: Story = {
  render: () => ({
    components: { Combobox },
    setup() {
      const CHANNELS = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: 'Push notification' },
      ];
      return { CHANNELS };
    },
    template: `<div class="bg-background text-foreground p-4">
      <Combobox placeholder="Chọn kênh" :items="CHANNELS" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('combobox');
    await expect(input).toHaveAttribute('placeholder', 'Chọn kênh');
    // Anchor hộp viền ≥24 CSS px chiều cao (2.5.8 target size).
    const anchor = input.parentElement as HTMLElement;
    const { height } = anchor.getBoundingClientRect();
    await expect(height >= 24, `anchor height ${height}`).toBe(true);

    // Mở bằng click thật (vitest/browser CDP): listbox portal với đủ option.
    const { userEvent: realUserEvent } = await import('vitest/browser');
    // reka combobox: click input chỉ focus (openOnClick mặc định false),
    // mở danh sách qua nút chevron "Show popup".
    await realUserEvent.click(
      canvas.getByRole('button', { name: 'Show popup' }),
    );
    const body = within(document.body);
    const options = body.getAllByRole('option');
    await expect(options.length >= 3, `options ${options.length}`).toBe(true);
    await expect(input).toHaveAttribute('aria-expanded', 'true');
  },
};

export const DarkTheme: Story = {
  // Portal theme rule: listbox mount dưới document.body; theme dark cho
  // panel qua html/body; story chỉ assert wrapper + input trong dark (nhất
  // quán với Select/DropdownMenu).
  render: () => ({
    components: { Combobox },
    setup: () => {
      const CHANNELS = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: 'Push notification' },
      ];
      return { CHANNELS, darkThemeClassName };
    },
    template: `<div class="bg-background text-foreground p-4" :class="darkThemeClassName">
      <Combobox placeholder="Chọn kênh dark" :items="CHANNELS" />
    </div>`,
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

export const SemanticRoles: Story = {
  render: () => ({
    components: { Combobox },
    setup() {
      const CHANNELS = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: 'Push notification' },
      ];
      return { CHANNELS };
    },
    template: `<div class="bg-background text-foreground p-4">
      <label for="combo-channel" class="text-sm">Kênh liên hệ</label>
      <Combobox
        id="combo-channel"
        placeholder="Chọn kênh"
        :items="CHANNELS"
        model-value="email"
      />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Input role=combobox (ARIA 1.2) có tên qua label[for]; id fallthrough
    // trúng đúng input.
    const input = canvas.getByRole('combobox', { name: 'Kênh liên hệ' });
    await expect(input).toHaveAttribute('aria-expanded', 'false');

    const { userEvent: realUserEvent } = await import('vitest/browser');
    // reka combobox: click input chỉ focus (openOnClick mặc định false),
    // mở danh sách qua nút chevron "Show popup".
    await realUserEvent.click(
      canvas.getByRole('button', { name: 'Show popup' }),
    );
    const body = within(document.body);
    await waitListbox();
    const listbox = body.getByRole('listbox');
    await expect(listbox).toBeDefined();
    // aria-controls trỏ đúng listbox id khi mở.
    const controls = input.getAttribute('aria-controls');
    await expect(controls).toBeTruthy();
    await expect(document.getElementById(controls ?? '')).toBe(listbox);
    // Option đã chọn mang aria-selected=true.
    const selected = body.getByRole('option', { selected: true });
    await expect(selected).toHaveAccessibleName('Email');
  },
};

// ─── C. Keyboard & focus ─────────────────────────────────────────────────────

export const KeyboardFilterAndSelect: Story = {
  render: () => ({
    components: { Combobox },
    setup() {
      const CHANNELS = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: 'Push notification' },
      ];
      return { CHANNELS };
    },
    template: `<div class="bg-background text-foreground p-4">
      <Combobox placeholder="Chọn kênh" :items="CHANNELS" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('combobox');

    // Tab chạm input: focus-within ring 2px solid trên ANCHOR, đạt 3:1.
    await userEvent.tab();
    await expect(input).toHaveFocus();
    await new Promise((resolve) => {
      requestAnimationFrame(resolve);
    });
    const anchor = input.parentElement as HTMLElement;
    const style = getComputedStyle(anchor);
    await expect(style.outlineStyle).toBe('solid');
    await expect(style.outlineWidth).toBe('2px');
    const ring = parseCssColor(style.outlineColor);
    // Anchor nền trong suốt (Root còn bọc thêm element không nền); leo lên
    // cây DOM tìm nền opaque thật (wrapper bg-background của story).
    let host: HTMLElement | null = anchor;
    let backdrop: ReturnType<typeof parseCssColor> | undefined;
    while (host && host !== document.documentElement) {
      const candidate = parseCssColor(getComputedStyle(host).backgroundColor);
      if (candidate && candidate.alpha >= 1) {
        backdrop = candidate;
        break;
      }
      host = host.parentElement;
    }
    if (!ring || !backdrop) {
      throw new Error(
        `focus ring colors unparseable: ${style.outlineColor} / no opaque backdrop`,
      );
    }
    // outline-ring có thể bán trong suốt, composite lên backdrop thật
    // trước khi đo 3:1 (pattern button.stories).
    const ringOnBackdrop = compositeOver(ring, backdrop);
    await expect(
      contrastRatio(ringOnBackdrop, backdrop) >= 3,
      `focus ring contrast ${contrastRatio(ringOnBackdrop, backdrop)} >= 3`,
    ).toBe(true);

    // Gõ chữ LỌC listbox ngay (reka filter), highlight vào mục khớp đầu.
    await userEvent.keyboard('pu');
    const body = within(document.body);
    const options = body.getAllByRole('option');
    await expect(
      options.length >= 1,
      `options after filter ${options.length}`,
    ).toBe(true);
    // Chỉ option khớp 'pu' còn lại: Push notification.
    const labels = options.map((option) => option.textContent);
    for (const label of labels) {
      await expect(label.toLowerCase().includes('pu')).toBe(true);
    }
    await userEvent.keyboard('{ArrowDown}');
    await expectHighlighted(options[0]);

    // Enter chọn mục đang highlight: model chọn, listbox đóng.
    await userEvent.keyboard('{Enter}');
    for (let frameIndex = 0; frameIndex < 10; frameIndex += 1) {
      await raf();
      if (!document.querySelector('[role="listbox"]')) {
        break;
      }
    }
    await expect(document.querySelector('[role="listbox"]')).toBeNull();
    await expect(input).toHaveValue('push');
    await expect(input).toHaveAttribute('aria-expanded', 'false');
  },
};

// ─── D. Native behavior ──────────────────────────────────────────────────────

export const ControlledOpen: Story = {
  // v-model:open: nút ngoài đóng listbox programmatically. `open` là ref
  // từ setup; template binding `v-model:open` tự wire update:open.
  render: () => ({
    components: { Combobox },
    setup: () => {
      const CHANNELS = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: 'Push notification' },
      ];
      const open = ref(false);
      const close = () => {
        open.value = false;
      };
      return { open, close, CHANNELS };
    },
    template: `<div class="flex items-center gap-3 bg-background text-foreground p-4">
      <Combobox
        placeholder="Chọn kênh"
        :items="CHANNELS"
        v-model:open="open"
      />
      <button type="button" data-testid="force-close" @click="close">
        Đóng danh sách
      </button>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('combobox');
    const { userEvent: realUserEvent } = await import('vitest/browser');
    // reka combobox: click input chỉ focus (openOnClick mặc định false),
    // mở danh sách qua nút chevron "Show popup".
    await realUserEvent.click(
      canvas.getByRole('button', { name: 'Show popup' }),
    );
    await expect(document.querySelector('[role="listbox"]')).not.toBeNull();

    await realUserEvent.click(canvas.getByTestId('force-close'));
    for (let frameIndex = 0; frameIndex < 10; frameIndex += 1) {
      await raf();
      if (!document.querySelector('[role="listbox"]')) {
        break;
      }
    }
    await expect(document.querySelector('[role="listbox"]')).toBeNull();
    await expect(input).toHaveAttribute('aria-expanded', 'false');
  },
};

export const Disabled: Story = {
  render: () => ({
    components: { Combobox },
    setup() {
      const CHANNELS = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: 'Push notification' },
      ];
      return { CHANNELS };
    },
    template: `<div class="bg-background text-foreground p-4">
      <Combobox placeholder="Bị vô hiệu" :items="CHANNELS" disabled />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('combobox');
    await expect(input).toBeDisabled();
    // Click/keyboard đều không mở listbox.
    await userEvent.click(input);
    await expect(document.querySelector('[role="listbox"]')).toBeNull();
    await userEvent.keyboard('{ArrowDown}');
    await expect(document.querySelector('[role="listbox"]')).toBeNull();
    await expect(input).toHaveAttribute('aria-expanded', 'false');
  },
};

export const ModelSelection: Story = {
  render: () => ({
    components: { Combobox },
    setup: () => {
      const CHANNELS = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: 'Push notification' },
      ];
      const selected = ref<string>();
      return { selected, CHANNELS };
    },
    template: `<div class="bg-background text-foreground p-4">
      <Combobox placeholder="Chọn kênh" :items="CHANNELS" v-model="selected" />
      <p data-testid="selected-label">
        {{ selected ? 'Đã chọn: ' + selected : 'Chưa chọn' }}
      </p>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const { userEvent: realUserEvent } = await import('vitest/browser');
    // reka combobox: click input chỉ focus (openOnClick mặc định false),
    // mở danh sách qua nút chevron "Show popup".
    await realUserEvent.click(
      canvas.getByRole('button', { name: 'Show popup' }),
    );
    const body = within(document.body);
    await realUserEvent.click(
      body.getByRole('option', { name: 'Push notification' }),
    );
    for (let frameIndex = 0; frameIndex < 10; frameIndex += 1) {
      await raf();
      if (canvas.getByTestId('selected-label').textContent !== 'Chưa chọn') {
        break;
      }
    }
    await expect(canvas.getByTestId('selected-label').textContent).toBe(
      'Đã chọn: push',
    );
    await expect(document.querySelector('[role="listbox"]')).toBeNull();
  },
};

// ─── E. Accessibility edge cases ─────────────────────────────────────────────

export const EmptyState: Story = {
  render: () => ({
    components: { Combobox },
    setup() {
      const CHANNELS = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: 'Push notification' },
      ];
      return { CHANNELS };
    },
    template: `<div class="bg-background text-foreground p-4">
      <Combobox placeholder="Chọn kênh" :items="CHANNELS" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('combobox');
    const { userEvent: realUserEvent } = await import('vitest/browser');
    // reka combobox: click input chỉ focus (openOnClick mặc định false),
    // mở danh sách qua nút chevron "Show popup".
    await realUserEvent.click(
      canvas.getByRole('button', { name: 'Show popup' }),
    );
    // Trọng tâm gõ phải là input: click input để focus (chevron click giữ
    // focus ở nút).
    await realUserEvent.click(input);
    // Gõ chuỗi không khớp: option thật biến mất hết, khối empty hiện với
    // thông điệp mặc định.
    await userEvent.keyboard('zzz');
    for (let frameIndex = 0; frameIndex < 20; frameIndex += 1) {
      const options = document.querySelectorAll('[role="option"]');
      const onlyEmpty =
        options.length === 1 && options[0]?.textContent === 'No results found';
      if (onlyEmpty) {
        break;
      }
      await raf();
    }
    const options = document.querySelectorAll('[role="option"]');
    await expect(options).toHaveLength(1);
    await expect(options[0]?.textContent).toBe('No results found');
  },
};

export const DisabledItemSkipped: Story = {
  render: () => ({
    components: { Combobox },
    setup: () => {
      const items = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS', disabled: true },
        { value: 'push', label: 'Push notification' },
      ];
      return { items };
    },
    template: `<div class="bg-background text-foreground p-4">
      <Combobox placeholder="Chọn kênh" :items="items" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('combobox');
    const { userEvent: realUserEvent } = await import('vitest/browser');
    // Focus input rồi ArrowDown: mở listbox + highlight mục đầu (luồng
    // bàn phím thuần; click input không mở vì openOnClick mặc định false).
    await realUserEvent.click(input);
    await userEvent.keyboard('{ArrowDown}');
    const body = within(document.body);
    const sms = body.getByRole('option', { name: 'SMS' });
    await expect(sms).toHaveAttribute('aria-disabled', 'true');
    await expect(sms).toHaveAttribute('data-disabled', '');

    // Điều hướng mũi tên NHẢY QUA mục disabled (email → push).
    const options = body.getAllByRole('option');
    await expectHighlighted(options[0]);
    await userEvent.keyboard('{ArrowDown}');
    await expectHighlighted(options[2]);
    await expect(options[1]).not.toHaveAttribute('data-highlighted');
  },
};

export const LongOptionLabels: Story = {
  render: () => ({
    components: { Combobox },
    setup: () => {
      const items = [
        {
          value: 'newsletter',
          label: 'Bản tin định kỳ hàng tuần dành cho khách hàng doanh nghiệp',
        },
        { value: 'sms', label: 'SMS' },
      ];
      return { items };
    },
    template: `<div class="bg-background text-foreground p-4">
      <Combobox placeholder="Chọn kênh" :items="items" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const { userEvent: realUserEvent } = await import('vitest/browser');
    // reka combobox: click input chỉ focus (openOnClick mặc định false),
    // mở danh sách qua nút chevron "Show popup".
    await realUserEvent.click(
      canvas.getByRole('button', { name: 'Show popup' }),
    );
    const body = within(document.body);
    // Nhãn localization dài: accessible name đầy đủ, không cắt cụt; option
    // không tràn màn hình.
    const option = body.getByRole('option', {
      name: 'Bản tin định kỳ hàng tuần dành cho khách hàng doanh nghiệp',
    });
    const { width } = option.getBoundingClientRect();
    await expect(width <= window.innerWidth, `option width ${width}`).toBe(
      true,
    );
  },
};

// ─── F. Motion contract ──────────────────────────────────────────────────────

// Listbox fade-in ENTER-ONLY khi mở (token var); đóng tức thời (Presence
// unmount khi class ngừng match); chevron xoay 180° theo data-state của
// anchor, duration-micro; reduced motion: mở/lọc/chọn vẫn tức thời.
export const FadeInMotion: Story = {
  render: () => ({
    components: { Combobox },
    setup() {
      const CHANNELS = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: 'Push notification' },
      ];
      return { CHANNELS };
    },
    template: `<div class="bg-background text-foreground p-4">
      <Combobox placeholder="Chọn kênh" :items="CHANNELS" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('combobox');
    const { userEvent: realUserEvent } = await import('vitest/browser');

    // Mở bằng click: panel portal có fade-in đúng token (name + duration +
    // easing).
    await realUserEvent.click(
      canvas.getByRole('button', { name: 'Show popup' }),
    );
    await waitListbox();
    const listbox = within(document.body).getByRole('listbox');
    const styles = getComputedStyle(listbox);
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

    // Chevron xoay 180° khi mở; poll theo frame (transition micro đang chạy
    // thì computed rotate là giá trị trung gian).
    const chevron = canvasElement.querySelector('svg');
    if (!chevron) {
      throw new Error('combobox anchor must render a chevron icon');
    }
    for (let frameIndex = 0; frameIndex < 40; frameIndex += 1) {
      if (getComputedStyle(chevron).rotate === '180deg') {
        break;
      }
      await raf();
    }
    await expect(getComputedStyle(chevron).rotate).toBe('180deg');

    // Escape đóng: tức thời; focus về input trước (Escape xử lý trên input).
    await realUserEvent.click(input);
    await userEvent.keyboard('{Escape}');
    for (let frameIndex = 0; frameIndex < 10; frameIndex += 1) {
      await raf();
      if (!document.querySelector('[role="listbox"]')) {
        break;
      }
    }
    await expect(document.querySelector('[role="listbox"]')).toBeNull();
    for (let frameIndex = 0; frameIndex < 40; frameIndex += 1) {
      // Poll THẲNG tới trạng thái đích 'none'; dừng ở frame trung gian
      // (transition micro đang chạy) sẽ bắt giá trị giữ phần.
      if (getComputedStyle(chevron).rotate === 'none') {
        break;
      }
      await raf();
    }
    await expect(getComputedStyle(chevron).rotate).toBe('none');

    // Reduced motion: animation none, luồng gõ/chọn vẫn tức thời.
    const { cdp } = await import('vitest/browser');
    const send = (cdp() as unknown as CdpLike).send.bind(cdp());
    const setMedia = (value: string) =>
      send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value }],
      });
    try {
      await setMedia('reduce');
      await waitReducedMotion();
      await realUserEvent.click(
        canvas.getByRole('button', { name: 'Show popup' }),
      );
      await waitListbox();
      const reducedListbox = within(document.body).getByRole('listbox');
      await expect(getComputedStyle(reducedListbox).animationName).toBe('none');
      await realUserEvent.click(input);
      await userEvent.keyboard('pu');
      await userEvent.keyboard('{ArrowDown}');
      await userEvent.keyboard('{Enter}');
      for (let frameIndex = 0; frameIndex < 10; frameIndex += 1) {
        await raf();
        if (!document.querySelector('[role="listbox"]')) {
          break;
        }
      }
      await expect(document.querySelector('[role="listbox"]')).toBeNull();
      await expect(input).toHaveValue('push');
    } finally {
      await setMedia('');
    }
  },
};

// Anchor transition-colors: property gồm màu, duration từ token micro;
// reduced motion gỡ transition sạch (motion-reduce:transition-none).
export const AnchorColorTransition: Story = {
  render: () => ({
    components: { Combobox },
    setup() {
      const CHANNELS = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: 'Push notification' },
      ];
      return { CHANNELS };
    },
    template: `<div class="bg-background text-foreground p-4">
      <Combobox placeholder="Chọn kênh" :items="CHANNELS" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('combobox');
    const anchor = input.parentElement as HTMLElement;
    const style = getComputedStyle(anchor);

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

    // Reduced motion: transition gỡ sạch, property none.
    const { cdp } = await import('vitest/browser');
    const send = (cdp() as unknown as CdpLike).send.bind(cdp());
    const setMedia = (value: string) =>
      send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value }],
      });
    try {
      await setMedia('reduce');
      await waitReducedMotion();
      const reduced = getComputedStyle(anchor);
      await expect(reduced.transitionProperty).toBe('none');
    } finally {
      await setMedia('');
    }
  },
};
