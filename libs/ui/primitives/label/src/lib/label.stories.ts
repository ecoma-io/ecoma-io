// Stories tiêu thụ public API qua tên package đúng như một app thật,
// chứng minh consumer không cần chạm vào source path nội bộ.
//
// Tổ chức theo 5 nhóm accessibility (quy chuẩn trong
// storybook/docs/accessibility.md):
//   A. Variants & sizes            — size, dark, target size.
//   B. Semantic & accessible names — label/for đặt accessible name cho control.
//   C. Keyboard & focus            — click label focus control; label không tabbable.
//   D. Native behavior             — association qua for/id và qua bọc control.
//   E. Accessibility edge cases    — label dài/localization, RTL.
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import {
  darkThemeClassName,
  parseCssColor,
  relativeLuminance,
} from '@ecoma-io/ui-foundation';

import { Label } from '@ecoma-io/ui-label';

const meta = {
  title: 'Primitives/Label',
  component: Label,
  tags: ['autodocs'],
  argTypes: {
    size: {
      control: 'select',
      options: ['sm', 'default', 'lg'],
      description: 'Kích thước chữ của Label.',
    },
  },
} satisfies Meta<typeof Label>;

export default meta;
type Story = StoryObj<typeof meta>;

// ─── A. Variants & sizes ─────────────────────────────────────────────────────

export const Sizes: Story = {
  render: () => ({
    components: { Label },
    template: `
      <div class="flex flex-col gap-2">
        <Label size="sm">Nhỏ</Label>
        <Label size="default">Mặc định</Label>
        <Label size="lg">Lớn</Label>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const labels = canvas.getAllByText(/^(Nhỏ|Mặc định|Lớn)$/);
    // Target size 2.5.8 theo nghĩa hàng text: label không phải target tương
    // tác riêng; height ≥24 không bắt buộc nhưng size phải phân biệt thật.
    const small = labels[0];
    const medium = labels[1];
    const large = labels[2];
    if (!small || !medium || !large) {
      throw new Error('Sizes story must render exactly three labels');
    }
    const smallSize = Number.parseFloat(getComputedStyle(small).fontSize);
    const mediumSize = Number.parseFloat(getComputedStyle(medium).fontSize);
    const largeSize = Number.parseFloat(getComputedStyle(large).fontSize);
    await expect(mediumSize).toBeGreaterThan(smallSize);
    await expect(largeSize).toBeGreaterThan(mediumSize);
  },
};

export const DarkTheme: Story = {
  render: () => ({
    components: { Label },
    setup: () => ({ darkThemeClassName }),
    template: `
      <div :class="[darkThemeClassName, 'bg-background', 'text-foreground', 'p-4']">
        <Label for="dark-label-input">Trong dark theme</Label>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    // Guard chống wrapper hỏng: nền story phải thật sự là giá trị DARK
    // (luminance thấp), nếu class `.dark` không áp dụng, coverage dark mất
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
    components: { Label },
    template: `
      <div class="flex flex-col gap-1">
        <Label for="ecoma-name">Họ và tên</Label>
        <input id="ecoma-name" class="h-9 rounded-md border" />
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // label[for] trúng đúng control: accessible name của input lấy từ Label,
    // association là giá trị cốt lõi của primitive này (1.3.1, 4.1.2).
    await expect(canvas.getByLabelText('Họ và tên')).toBe(
      canvasElement.querySelector('input'),
    );
    await expect(canvasElement.querySelector('input')).toHaveAccessibleName(
      'Họ và tên',
    );
  },
};

// ─── C. Keyboard & focus ─────────────────────────────────────────────────────

export const ClickFocusesControl: Story = {
  render: () => ({
    components: { Label },
    template: `
      <div class="flex flex-col gap-1 bg-background p-4">
        <Label for="ecoma-click">Nhãn bấm được</Label>
        <input id="ecoma-click" class="h-9 rounded-md border" />
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const label = canvas.getByText('Nhãn bấm được');
    const input = canvasElement.querySelector('input');
    if (!input) {
      throw new Error('ClickFocusesControl story must render an <input>');
    }
    // Click label thật trên Chromium: focus chuyển sang control được liên kết
    // (hành vi native của <label>), label tự thân không giữ focus.
    label.click();
    await expect(document.activeElement).toBe(input);

    // Label không phải tab stop (2.1.1: vai trò keyboard thuộc control):
    // blur rồi Tab lại từ đầu nhóm, focus tới INPUT, không dừng ở label.
    input.blur();
    await userEvent.tab();
    await expect(document.activeElement).toBe(input);
    await userEvent.tab();
    await expect(document.activeElement).not.toBe(input);
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await expect(document.activeElement).toBe(input);
  },
};

// ─── D. Native behavior ──────────────────────────────────────────────────────

export const WrappingAssociation: Story = {
  render: () => ({
    components: { Label },
    template: `
      <Label class="flex items-center gap-2">
        <input />
        <span>Nhãn bọc control</span>
      </Label>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Association không cần for/id khi label BỌC control (native), accname
    // của input lấy từ text bên trong label bọc nó.
    const input = canvasElement.querySelector('input');
    if (!input) {
      throw new Error('WrappingAssociation story must render an <input>');
    }
    await expect(input).toHaveAccessibleName('Nhãn bọc control');
    canvas.getByText('Nhãn bọc control').click();
    await expect(document.activeElement).toBe(input);
  },
};

// ─── E. Accessibility edge cases ─────────────────────────────────────────────

export const LongLocalizedLabel: Story = {
  render: () => ({
    components: { Label },
    template: `
      <div class="flex flex-col gap-1">
        <Label for="ecoma-long">Địa chỉ giao hàng chi tiết đầy đủ</Label>
        <div dir="rtl">
          <Label for="ecoma-rtl">التسمية بالعربية</Label>
        </div>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const long = canvas.getByText('Địa chỉ giao hàng chi tiết đầy đủ');
    // Label dài không bị cắt: wrap tự nhiên (không nowrap), cao thêm thay
    // vì mất nội dung; chữ dùng token foreground (axe color-contrast phủ).
    await expect(getComputedStyle(long).whiteSpace).not.toBe('nowrap');
    // RTL: hướng văn bản thật trên phần tử, fixture tiếng Ả Rập là dữ liệu
    // người dùng mẫu (exemption cho phép).
    const rtl = canvas.getByText('التسمية بالعربية');
    await expect(getComputedStyle(rtl).direction).toBe('rtl');
  },
};
