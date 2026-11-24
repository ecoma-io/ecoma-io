// Stories tiêu thụ public API qua tên package đúng như một app thật,
// chứng minh consumer không cần chạm vào source path nội bộ.
//
// Tổ chức theo 5 nhóm accessibility (quy chuẩn trong
// storybook/docs/accessibility.md):
//   A. Variants & sizes            : size, dark, target size.
//   B. Semantic & accessible names : label/for, aria-label.
//   C. Keyboard & focus            : Tab thật, gõ phím thật, focus-visible.
//   D. Native behavior             : form submit, disabled, readonly, v-model.
//   E. Accessibility edge cases    : invalid, giá trị dài, RTL.
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import {
  contrastRatio,
  darkThemeClassName,
  parseCssColor,
  relativeLuminance,
} from '@ecoma-io/ui-foundation';
import { ref } from 'vue';

import { Input } from '@ecoma-io/ui-input';

const meta = {
  title: 'Primitives/Input',
  component: Input,
  tags: ['autodocs'],
  argTypes: {
    size: {
      control: 'select',
      options: ['sm', 'default', 'lg'],
      description: 'Kích thước của input.',
    },
    invalid: {
      control: 'boolean',
      description: 'Trạng thái lỗi: đặt aria-invalid và viền destructive.',
    },
  },
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

// ─── A. Variants & sizes ─────────────────────────────────────────────────────

export const Sizes: Story = {
  render: () => ({
    components: { Input },
    template: `<div class="flex flex-col gap-2">
      <Input size="sm" placeholder="Small" />
      <Input size="default" placeholder="Default" />
      <Input size="lg" placeholder="Large" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const inputs = canvas.getAllByRole('textbox');
    // Target size 2.5.8: CẢ HAI chiều ≥24 CSS px (sm = 32px cao, w-full rộng).
    for (const input of inputs) {
      const rect = input.getBoundingClientRect();
      await expect(rect.height).toBeGreaterThanOrEqual(24);
      await expect(rect.width).toBeGreaterThanOrEqual(24);
    }
    // Parse qua null checks thay vì non-null assertion (eslint cấm `!`).
    const small = inputs[0];
    const medium = inputs[1];
    const large = inputs[2];
    if (!small || !medium || !large) {
      throw new Error('Sizes story must render exactly three inputs');
    }
    await expect(medium.getBoundingClientRect().height).toBeGreaterThan(
      small.getBoundingClientRect().height,
    );
    await expect(large.getBoundingClientRect().height).toBeGreaterThan(
      medium.getBoundingClientRect().height,
    );
  },
};

export const DarkTheme: Story = {
  render: () => ({
    components: { Input },
    setup: () => ({ darkThemeClassName }),
    template: `<div class="bg-background text-foreground p-4" :class="darkThemeClassName">
      <Input placeholder="Trong dark theme" />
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
    components: { Input },
    template: `<div class="flex flex-col gap-1">
      <label for="ecoma-email">Địa chỉ email</label>
      <Input id="ecoma-email" type="email" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Accessible name lấy từ label được liên kết qua for/id, không hardcode name
    // trong component (association là việc của composition, contract ghi rõ).
    await expect(canvas.getByRole('textbox')).toHaveAccessibleName(
      'Địa chỉ email',
    );
  },
};

export const AriaLabelFallback: Story = {
  render: () => ({
    components: { Input },
    template:
      '<Input aria-label="Tìm kiếm sản phẩm" data-testid="ecoma-search" />',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Không có label hiển thị: aria-label phải cung cấp tên truy cập được.
    const input = canvas.getByRole('textbox');
    await expect(input).toHaveAccessibleName('Tìm kiếm sản phẩm');
    // Attr tùy ý của consumer fallthrough thật tới phần tử control trên
    // trình duyệt (không chỉ unit test happy-dom).
    await expect(canvas.getByTestId('ecoma-search')).toBe(input);
  },
};

// ─── C. Keyboard & focus ─────────────────────────────────────────────────────

export const KeyboardTyping: Story = {
  render: () => ({
    components: { Input },
    template: `<div class="flex flex-col gap-2 bg-background p-4">
      <Input id="order-code" aria-label="Mã đơn hàng" />
      <Input id="order-note" aria-label="Ghi chú" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = canvasElement.querySelector('div');
    if (!group) {
      throw new Error('KeyboardTyping story must render a group <div>');
    }
    const first = canvas.getByRole('textbox', { name: 'Mã đơn hàng' });
    const second = canvas.getByRole('textbox', { name: 'Ghi chú' });
    await userEvent.tab();
    await expect(first).toHaveFocus();
    // Focus-visible thật khi điều hướng bàn phím. Assert NGHIÊM như Button:
    // outline UA default của Chromium cũng tính `auto`/`1px`, nên chỉ kiểm
    // "not none + width > 0" là test theater; phải đúng pattern 2px solid
    // của focus-visible:outline-2 và màu ring đạt non-text 3:1 trên nền.
    // transition-colors animate màu ring ~150ms sau focus; chờ qua Web
    // Animations API thay vì sleep cứng.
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
    // Gõ phím thật: giá trị đi vào đúng input đang focus, Tab chuyển ô.
    await userEvent.keyboard('ECO-2026');
    await expect(first).toHaveValue('ECO-2026');
    await userEvent.tab();
    await expect(second).toHaveFocus();
    // Tab vượt input cuối phải RỜI nhóm, không keyboard trap (2.1.2).
    await userEvent.tab();
    await expect(group.contains(document.activeElement as Node)).toBe(false);
    // Shift+Tab quay lại đúng input cuối (focus order dự đoán được, 2.4.3).
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await expect(second).toHaveFocus();
  },
};

// ─── D. Native behavior ──────────────────────────────────────────────────────

export const FormSubmission: Story = {
  render: () => ({
    components: { Input },
    setup() {
      const submitted = ref<string | null>(null);
      const code = ref('');
      const onSubmit = () => {
        submitted.value = code.value;
      };
      return { onSubmit, submitted, code };
    },
    template: `<form class="flex gap-2" @submit.prevent="onSubmit">
      <Input v-model="code" aria-label="Mã đơn" name="code" />
      <button type="submit">Tra cứu</button>
      <output v-if="submitted !== null" data-testid="form-result">{{ submitted }}</output>
    </form>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('textbox', { name: 'Mã đơn' });
    await userEvent.type(input, 'ECO-42');
    // Enter trong input có nút submit kích hoạt implicit submission thật của
    // form; giá trị đọc qua v-model; handler hiển thị
    // kết quả ra <output> để play quan sát mà không cần spy mức module.
    await userEvent.keyboard('{Enter}');
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        resolve(null);
      });
    });
    await expect(canvas.getByTestId('form-result').textContent).toBe('ECO-42');
  },
};

export const DisabledAndReadonly: Story = {
  render: () => ({
    components: { Input },
    template: `<div class="flex flex-col gap-2">
      <Input aria-label="Bị vô hiệu" disabled />
      <Input aria-label="Chỉ đọc" readonly model-value="ECO-LOCKED" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const disabled = canvas.getByRole<HTMLInputElement>('textbox', {
      name: 'Bị vô hiệu',
    });
    const readonly = canvas.getByRole<HTMLInputElement>('textbox', {
      name: 'Chỉ đọc',
    });
    await expect(disabled).toBeDisabled();
    await expect(disabled).toHaveValue('');
    // readonly: nhận focus, gõ phím thật nhưng giá trị không đổi (native).
    await expect(readonly).not.toBeDisabled();
    await userEvent.click(readonly);
    await userEvent.keyboard('x');
    await expect(readonly).toHaveValue('ECO-LOCKED');
  },
};

export const ModelBinding: Story = {
  // v-model chia sẻ một ref giữa hai input: setup của render-object cho
  // reactive scope thật (ref ngoài component tĩnh không re-render mirror).
  render: () => ({
    components: { Input },
    setup: () => {
      const shared = ref('');
      return { shared };
    },
    template: `<div class="flex flex-col gap-2">
      <Input aria-label="Nguồn" v-model="shared" />
      <Input aria-label="Phản chiếu" v-model="shared" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const source = canvas.getByRole('textbox', { name: 'Nguồn' });
    const mirror = canvas.getByRole('textbox', { name: 'Phản chiếu' });
    await userEvent.type(source, 'A');
    // Cập nhật prop của mirror cần một lần re-render; đợi một frame thay vì
    // setTimeout cứng (pattern của KeyboardNavigation).
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        resolve(null);
      });
    });
    await expect(mirror).toHaveValue('A');
  },
};

// ─── E. Accessibility edge cases ─────────────────────────────────────────────

export const InvalidState: Story = {
  render: () => ({
    components: { Input },
    template: `<div class="flex flex-col gap-1">
      <label for="ecoma-phone">Số điện thoại</label>
      <Input id="ecoma-phone" invalid />
      <label for="ecoma-phone-ok">Số điện thoại hợp lệ</label>
      <Input id="ecoma-phone-ok" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const invalid = canvas.getByRole('textbox', { name: 'Số điện thoại' });
    const valid = canvas.getByRole('textbox', {
      name: 'Số điện thoại hợp lệ',
    });
    // aria-invalid là tín hiệu chuẩn cho trạng thái lỗi. Viền destructive
    // không mang nghĩa một mình nhưng PHẢI khác biệt thật: pin qua computed
    // border-color, vì xóa `aria-invalid:border-destructive` không bị axe
    // hay test nào bắt (axe không kiểm tra màu viền).
    await expect(invalid).toHaveAttribute('aria-invalid', 'true');
    const invalidBorder = getComputedStyle(invalid).borderColor;
    const validBorder = getComputedStyle(valid).borderColor;
    await expect(invalidBorder).not.toBe(validBorder);
  },
};

export const LongValueRtl: Story = {
  render: () => ({
    components: { Input },
    setup() {
      const longValue = 'x'.repeat(200);
      return { longValue };
    },
    template: `<div class="flex flex-col gap-2">
      <Input aria-label="Đường dẫn dài" :model-value="longValue" readonly />
      <div dir="rtl">
        <Input aria-label="العنوان بالعربية" />
      </div>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const long = canvas.getByRole<HTMLInputElement>('textbox', {
      name: 'Đường dẫn dài',
    });
    // Giá trị dài không mất dữ liệu (native input cuộn ngang).
    await expect(long.value).toHaveLength(200);
    // RTL: hướng văn bản thật trên control, fixture tiếng Ả Rập là dữ liệu
    // người dùng mẫu (exemption cho phép).
    const rtlInput = canvas.getByRole<HTMLInputElement>('textbox', {
      name: 'العنوان بالعربية',
    });
    await expect(getComputedStyle(rtlInput).direction).toBe('rtl');
  },
};
