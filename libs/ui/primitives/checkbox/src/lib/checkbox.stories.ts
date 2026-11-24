// Stories tiêu thụ public API qua tên package đúng như một app thật,
// chứng minh consumer không cần chạm vào source path nội bộ.
//
// Tổ chức theo 5 nhóm accessibility (quy chuẩn trong
// storybook/docs/accessibility.md):
//   A. Variants & sizes            : size (target size), dark.
//   B. Semantic & accessible names : label/for (reka tự đọc), aria-label.
//   C. Keyboard & focus            : Space toggle, focus-visible, trap.
//   D. Native behavior             : form hidden input, disabled, v-model.
//   E. Accessibility edge cases    : indeterminate, checked phân biệt thật.
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import {
  contrastRatio,
  darkThemeClassName,
  parseCssColor,
  relativeLuminance,
} from '@ecoma-io/ui-foundation';
import { ref } from 'vue';

import { Checkbox } from '@ecoma-io/ui-checkbox';

const meta = {
  title: 'Primitives/Checkbox',
  component: Checkbox,
  tags: ['autodocs'],
  argTypes: {
    size: {
      control: 'select',
      options: ['sm', 'default', 'lg'],
      description: 'Kích thước ô kiểm.',
    },
    disabled: {
      control: 'boolean',
      description: 'Vô hiệu tương tác.',
    },
    name: {
      control: 'text',
      description: 'Forward vào hidden input của reka-ui khi tham gia form.',
    },
  },
} satisfies Meta<typeof Checkbox>;

export default meta;
type Story = StoryObj<typeof meta>;

// ─── A. Variants & sizes ─────────────────────────────────────────────────────

export const Sizes: Story = {
  render: () => ({
    components: { Checkbox },
    template: `<div class="flex flex-col gap-2">
      <Checkbox size="sm" aria-label="Checkbox nhỏ" />
      <Checkbox size="default" aria-label="Checkbox mặc định" />
      <Checkbox size="lg" aria-label="Checkbox lớn" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const boxes = canvas.getAllByRole('checkbox');
    await expect(boxes.length).toBe(3);
    // Target size 2.5.8: ô nhỏ nhất cũng ≥24 CSS px cả hai chiều (size-6).
    for (const box of boxes) {
      const { width, height } = box.getBoundingClientRect();
      await expect(width >= 24, `width ${width}`).toBe(true);
      await expect(height >= 24, `height ${height}`).toBe(true);
    }
    const small = boxes[0];
    const medium = boxes[1];
    const large = boxes[2];
    if (!small || !medium || !large) {
      throw new Error('Sizes story must render exactly three checkboxes');
    }
    await expect(large.getBoundingClientRect().width).toBeGreaterThan(
      medium.getBoundingClientRect().width,
    );
    await expect(medium.getBoundingClientRect().width).toBeGreaterThan(
      small.getBoundingClientRect().width,
    );
  },
};

export const DarkTheme: Story = {
  render: () => ({
    components: { Checkbox },
    setup: () => ({ darkThemeClassName }),
    template: `<div class="bg-background text-foreground p-4" :class="darkThemeClassName">
      <Checkbox aria-label="Checkbox trong dark theme" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    // Guard chống wrapper hỏng: nền story phải thật sự là giá trị DARK
    // (luminance thấp); nếu class `.dark` không áp dụng, coverage dark mất
    // lặng lẽ. So luminance, không hardcode giá trị token.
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

export const LabelAssociation: Story = {
  render: () => ({
    components: { Checkbox },
    template: `<div class="flex items-center gap-2">
      <Checkbox id="ecoma-terms" />
      <label for="ecoma-terms">Tôi đồng ý điều khoản</label>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // reka-ui đọc label[for=id] và tự đặt aria-label trên control; click
    // label (button là labelable element) cũng toggle checkbox thật.
    const control = canvas.getByRole('checkbox');
    await expect(control).toHaveAccessibleName('Tôi đồng ý điều khoản');
    await userEvent.click(canvas.getByText('Tôi đồng ý điều khoản'));
    await expect(control).toHaveAttribute('aria-checked', 'true');
  },
};

export const AriaLabelFallback: Story = {
  render: () => ({
    components: { Checkbox },
    template: '<Checkbox aria-label="Chọn tất cả" data-testid="select-all" />',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Không có label hiển thị: aria-label phải cung cấp tên truy cập được.
    const control = canvas.getByRole('checkbox');
    await expect(control).toHaveAccessibleName('Chọn tất cả');
    await expect(canvas.getByTestId('select-all')).toBe(control);
  },
};

// ─── C. Keyboard & focus ─────────────────────────────────────────────────────

export const KeyboardToggle: Story = {
  render: () => ({
    components: { Checkbox },
    template: `<div class="flex flex-col gap-2 bg-background p-4">
      <Checkbox id="kb-check-1" aria-label="Kênh email" />
      <Checkbox id="kb-check-2" aria-label="Kênh SMS" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = canvasElement.querySelector('div');
    if (!group) {
      throw new Error('KeyboardToggle story must render a group <div>');
    }
    const first = canvas.getByRole('checkbox', { name: 'Kênh email' });
    const second = canvas.getByRole('checkbox', { name: 'Kênh SMS' });
    await userEvent.tab();
    await expect(first).toHaveFocus();
    // Focus-visible thật khi điều hướng bàn phím. Assert NGHIÊM như Button:
    // outline UA default của Chromium cũng tính `auto`/`1px`, phải đúng
    // pattern 2px solid và màu ring đạt non-text 3:1 trên nền.
    await new Promise((resolve) => {
      requestAnimationFrame(resolve);
    });
    await Promise.all(first.getAnimations().map((a) => a.finished));
    const style = getComputedStyle(first);
    await expect(style.outlineStyle).toBe('solid');
    await expect(style.outlineWidth).toBe('2px');
    const ring = parseCssColor(style.outlineColor);
    const groupBackground = parseCssColor(
      getComputedStyle(group).backgroundColor,
    );
    if (!ring || !groupBackground) {
      throw new Error(
        `Focus ring colors unparseable: ${style.outlineColor} / ${getComputedStyle(group).backgroundColor}`,
      );
    }
    await expect(
      contrastRatio(ring, groupBackground) >= 3,
      `focus ring contrast ${contrastRatio(ring, groupBackground)} >= 3`,
    ).toBe(true);
    // Space kích hoạt toggle thật trên Chromium: aria-checked đổi sau mỗi lần.
    await userEvent.keyboard(' ');
    await expect(first).toHaveAttribute('aria-checked', 'true');
    await userEvent.keyboard(' ');
    await expect(first).toHaveAttribute('aria-checked', 'false');
    // Tab chuyển ô đúng thứ tự DOM; Tab vượt control cuối RỜI nhóm (2.1.2).
    await userEvent.tab();
    await expect(second).toHaveFocus();
    await userEvent.tab();
    await expect(group.contains(document.activeElement as Node)).toBe(false);
    // Shift+Tab quay lại đúng control cuối (focus order dự đoán được, 2.4.3).
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await expect(second).toHaveFocus();
  },
};

// ─── D. Native behavior ──────────────────────────────────────────────────────

export const FormSubmission: Story = {
  render: () => ({
    components: { Checkbox },
    setup() {
      const submitted = ref<string | null>(null);
      const checked = ref(false);
      const onSubmit = () => {
        // Checkbox hidden input OFF không gửi giá trị, chuẩn hoá về chuỗi
        // rỗng để hiển thị, đúng như FormData.get trả null khi OFF.
        submitted.value = checked.value ? 'on' : '';
      };
      return { onSubmit, submitted, checked };
    },
    template: `<form class="flex flex-col gap-2" @submit.prevent="onSubmit">
      <div class="flex items-center gap-2">
        <Checkbox id="ecoma-newsletter" name="newsletter" v-model="checked" />
        <label for="ecoma-newsletter">Đăng ký bản tin</label>
      </div>
      <button type="submit">Lưu</button>
      <output v-if="submitted !== null" data-testid="form-result">{{ submitted }}</output>
    </form>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const control = canvas.getByRole('checkbox');
    const result = () => canvas.getByTestId('form-result').textContent;
    // Unchecked: hidden input không gửi giá trị. Handler hiển thị kết quả ra
    // <output> để play quan sát mà không cần spy mức module.
    await userEvent.click(canvas.getByText('Lưu'));
    await expect(result()).toBe('');
    // Checked → giá trị 'on' (hidden input của reka-ui).
    await userEvent.click(control);
    await expect(control).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(canvas.getByText('Lưu'));
    await expect(result()).toBe('on');
  },
};

export const Disabled: Story = {
  render: () => ({
    components: { Checkbox },
    template:
      '<Checkbox disabled aria-label="Bị vô hiệu" data-testid="disabled-box" />',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const control = canvas.getByRole('checkbox');
    // Disabled không kích hoạt được (không click, không keyboard).
    await expect(control).toBeDisabled();
    await userEvent.click(control);
    await expect(control).toHaveAttribute('aria-checked', 'false');
    await userEvent.keyboard(' ');
    await expect(control).toHaveAttribute('aria-checked', 'false');
  },
};

export const ModelBinding: Story = {
  // v-model chia sẻ một ref giữa hai checkbox: setup của render-object cho
  // reactive scope thật (ref ngoài component tĩnh không re-render mirror).
  render: () => ({
    components: { Checkbox },
    setup: () => {
      const shared = ref<boolean | 'indeterminate'>(false);
      return { shared };
    },
    template: `<div class="flex flex-col gap-2">
      <Checkbox aria-label="Nguồn" v-model="shared" />
      <Checkbox aria-label="Phản chiếu" v-model="shared" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const source = canvas.getByRole('checkbox', { name: 'Nguồn' });
    const mirror = canvas.getByRole('checkbox', { name: 'Phản chiếu' });
    await userEvent.click(source);
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        resolve(null);
      });
    });
    await expect(mirror).toHaveAttribute('aria-checked', 'true');
  },
};

// ─── E. Accessibility edge cases ─────────────────────────────────────────────

export const IndeterminateState: Story = {
  render: () => ({
    components: { Checkbox },
    template:
      '<Checkbox model-value="indeterminate" aria-label="Chọn một phần" data-testid="partial-box" />',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const control = canvas.getByTestId('partial-box');
    // Indeterminate: aria-checked="mixed" (chuẩn WCAG cho trạng thái thứ ba),
    // icon chỉ báo render, và click thoát vòng lặp sang checked.
    await expect(control).toHaveAttribute('aria-checked', 'mixed');
    await expect(control.getAttribute('data-state')).toBe('indeterminate');
    const icon = control.querySelector('svg');
    if (!icon) {
      throw new Error(
        'IndeterminateState story must render an indicator icon <svg>',
      );
    }
    await expect(icon.tagName.toLowerCase()).toBe('svg');
    await userEvent.click(control);
    await expect(control).toHaveAttribute('aria-checked', 'true');
    await expect(control.getAttribute('data-state')).toBe('checked');
  },
};

export const CheckedStateVisual: Story = {
  render: () => ({
    components: { Checkbox },
    template: `<div class="flex items-center gap-2">
      <Checkbox aria-label="Trạng thái tắt" data-testid="off" />
      <Checkbox aria-label="Trạng thái bật" model-value data-testid="on" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const off = canvas.getByTestId('off');
    const on = canvas.getByTestId('on');
    // Trạng thái bật/tắt phải phân biệt thật trên DOM: data-state và màu nền
    // khác nhau (axe không kiểm tra màu ô kiểm, pin bằng assertion).
    await expect(off.getAttribute('data-state')).toBe('unchecked');
    await expect(on.getAttribute('data-state')).toBe('checked');
    const offBg = getComputedStyle(off).backgroundColor;
    const onBg = getComputedStyle(on).backgroundColor;
    await expect(onBg).not.toBe(offBg);
  },
};

export const LongLabelAssociation: Story = {
  render: () => ({
    components: { Checkbox },
    template: `<div class="flex items-center gap-2">
      <Checkbox id="ecoma-long-check" />
      <label for="ecoma-long-check">
        Chia sẻ dữ liệu phân tích ẩn danh với đối tác tích hợp bên thứ ba
      </label>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const control = canvas.getByRole('checkbox');
    await expect(control).toHaveAccessibleName(
      'Chia sẻ dữ liệu phân tích ẩn danh với đối tác tích hợp bên thứ ba',
    );
  },
};

// ─── F. Motion contract ──────────────────────────────────────────────────────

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

// Indicator fade-in: check có animation theo token, uncheck indicator biến
// mất TỨC THỜI (data-state unmatch → Presence unmount ngay, chống kẹt
// unmountSuspended), reduced motion thì aria-checked vẫn đổi tức thời.
export const IndicatorMotion: Story = {
  render: () => ({
    components: { Checkbox },
    template:
      '<Checkbox aria-label="Đồng ý điều khoản" data-testid="motion-box" />',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const control = canvas.getByTestId('motion-box');
    const indicatorOf = () => control.querySelector('span');

    await expect(indicatorOf()).toBeNull();
    await userEvent.click(control);
    await expect(control).toHaveAttribute('data-state', 'checked');
    for (let frameIndex = 0; frameIndex < 20; frameIndex += 1) {
      if (indicatorOf()) {
        break;
      }
      await raf();
    }
    const indicator = indicatorOf();
    if (!indicator) {
      throw new Error('checked checkbox must render its indicator');
    }
    await expect(getComputedStyle(indicator).animationName).toBe(
      'ecoma-fade-in',
    );

    // Uncheck: biến mất trong vài frame; class ngừng match data-state
    // 'unchecked' trước khi Presence unmount, không kẹt chờ animationend.
    await userEvent.click(control);
    for (let frameIndex = 0; frameIndex < 20; frameIndex += 1) {
      if (!indicatorOf()) {
        break;
      }
      await raf();
    }
    await expect(indicatorOf()).toBeNull();

    // Reduced motion: animation none, feedback state vẫn tức thời.
    const { cdp } = await import('vitest/browser');
    const send = (cdp() as unknown as CdpLike).send.bind(cdp());
    const setMedia = (value: string) =>
      send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value }],
      });
    try {
      await setMedia('reduce');
      await raf();
      await userEvent.click(control);
      await expect(control).toHaveAttribute('aria-checked', 'true');
      const reducedIndicator = indicatorOf();
      if (!reducedIndicator) {
        throw new Error('checked checkbox must render its indicator');
      }
      await expect(getComputedStyle(reducedIndicator).animationName).toBe(
        'none',
      );
    } finally {
      await setMedia('');
    }
  },
};
