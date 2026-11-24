// Stories tiêu thụ public API qua tên package đúng như một app thật,
// chứng minh consumer không cần chạm vào source path nội bộ.
//
// Tổ chức theo 5 nhóm accessibility (quy chuẩn trong
// storybook/docs/accessibility.md):
//   A. Variants & sizes            — size, dark, tăng trưởng theo nội dung.
//   B. Semantic & accessible names — label/for, aria-label.
//   C. Keyboard & focus            — Tab thật, gõ phím thật, focus-visible.
//   D. Native behavior             — form submit, disabled, readonly, v-model.
//   E. Accessibility edge cases    — invalid, giá trị dài, RTL.
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import {
  contrastRatio,
  darkThemeClassName,
  parseCssColor,
  relativeLuminance,
} from '@ecoma-io/ui-foundation';
import { ref } from 'vue';

import { Textarea } from '@ecoma-io/ui-textarea';

const meta = {
  title: 'Primitives/Textarea',
  component: Textarea,
  tags: ['autodocs'],
  argTypes: {
    size: {
      control: 'select',
      options: ['sm', 'default', 'lg'],
      description: 'Kích thước tối thiểu (min-height) của textarea.',
    },
    invalid: {
      control: 'boolean',
      description: 'Trạng thái lỗi: đặt aria-invalid và viền destructive.',
    },
  },
} satisfies Meta<typeof Textarea>;

export default meta;
type Story = StoryObj<typeof meta>;

// ─── A. Variants & sizes ─────────────────────────────────────────────────────

export const Sizes: Story = {
  render: () => ({
    components: { Textarea },
    template: `<div class="flex flex-col gap-2">
      <Textarea size="sm" placeholder="Small" />
      <Textarea size="default" placeholder="Default" />
      <Textarea size="lg" placeholder="Large" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const areas = canvas.getAllByRole('textbox');
    // Target size 2.5.8: CẢ HAI chiều ≥24 CSS px (min-h-16 = 64px, w-full).
    for (const area of areas) {
      const rect = area.getBoundingClientRect();
      await expect(rect.height).toBeGreaterThanOrEqual(24);
      await expect(rect.width).toBeGreaterThanOrEqual(24);
    }
    const small = areas[0];
    const medium = areas[1];
    const large = areas[2];
    if (!small || !medium || !large) {
      throw new Error('Sizes story must render exactly three textareas');
    }
    await expect(medium.getBoundingClientRect().height).toBeGreaterThan(
      small.getBoundingClientRect().height,
    );
    await expect(large.getBoundingClientRect().height).toBeGreaterThan(
      medium.getBoundingClientRect().height,
    );
  },
};

export const GrowsWithContent: Story = {
  render: () => ({
    components: { Textarea },
    template: '<Textarea aria-label="Mô tả" class="w-64" />',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const area = canvas.getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Mô tả',
    });
    // min-height (không h cứng): nội dung nhiều dòng phải làm textarea cao
    // thêm thay vì cuộn trong khung cố định.
    const before = area.getBoundingClientRect().height;
    await userEvent.type(area, 'Dòng 1\nDòng 2\nDòng 3\nDòng 4\nDòng 5');
    const after = area.getBoundingClientRect().height;
    await expect(after, `height grew ${before} -> ${after}`).toBeGreaterThan(
      before,
    );
  },
};

export const DarkTheme: Story = {
  render: () => ({
    components: { Textarea },
    setup: () => ({ darkThemeClassName }),
    template: `<div class="bg-background text-foreground p-4" :class="darkThemeClassName">
      <Textarea placeholder="Trong dark theme" />
    </div>`,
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
    components: { Textarea },
    template: `<div class="flex flex-col gap-1">
      <label for="ecoma-bio">Giới thiệu bản thân</label>
      <Textarea id="ecoma-bio" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Accessible name lấy từ label được liên kết qua for/id, association là
    // việc của composition, primitive không tự sinh id.
    await expect(canvas.getByRole('textbox')).toHaveAccessibleName(
      'Giới thiệu bản thân',
    );
  },
};

export const AriaLabelFallback: Story = {
  render: () => ({
    components: { Textarea },
    template:
      '<Textarea aria-label="Ghi chú đơn hàng" data-testid="ecoma-note" />',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Không có label hiển thị: aria-label phải cung cấp tên truy cập được.
    const area = canvas.getByRole('textbox');
    await expect(area).toHaveAccessibleName('Ghi chú đơn hàng');
    // Attr tùy ý của consumer fallthrough thật tới phần tử control trên
    // trình duyệt (không chỉ unit test happy-dom).
    await expect(canvas.getByTestId('ecoma-note')).toBe(area);
  },
};

// ─── C. Keyboard & focus ─────────────────────────────────────────────────────

export const KeyboardTyping: Story = {
  render: () => ({
    components: { Textarea },
    template: `<div class="flex flex-col gap-2 bg-background p-4">
      <Textarea id="ticket-desc" aria-label="Mô tả sự cố" />
      <Textarea id="ticket-note" aria-label="Ghi chú thêm" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = canvasElement.querySelector('div');
    if (!group) {
      throw new Error('KeyboardTyping story must render a group <div>');
    }
    const first = canvas.getByRole('textbox', { name: 'Mô tả sự cố' });
    const second = canvas.getByRole('textbox', { name: 'Ghi chú thêm' });
    await userEvent.tab();
    await expect(first).toHaveFocus();
    // Focus-visible thật khi điều hướng bàn phím. Assert NGHIÊM như Button:
    // outline UA default của Chromium cũng tính `auto`/`1px`, nên chỉ kiểm
    // "not none + width > 0" là test theater, phải đúng pattern 2px solid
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
    // Gõ phím thật: giá trị đi vào đúng textarea đang focus (gồm cả Enter,
    // native textarea xuống dòng, không submit form), Tab chuyển ô.
    await userEvent.keyboard('Dòng 1{Enter}Dòng 2');
    await expect(first).toHaveValue('Dòng 1\nDòng 2');
    await userEvent.tab();
    await expect(second).toHaveFocus();
    // Tab vượt textarea cuối phải RỜI nhóm, không keyboard trap (2.1.2).
    await userEvent.tab();
    await expect(group.contains(document.activeElement as Node)).toBe(false);
    // Shift+Tab quay lại đúng textarea cuối (focus order dự đoán được, 2.4.3).
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await expect(second).toHaveFocus();
  },
};

// ─── D. Native behavior ──────────────────────────────────────────────────────

export const FormSubmission: Story = {
  render: () => ({
    components: { Textarea },
    setup() {
      const submitted = ref<string | null>(null);
      const note = ref('');
      const onSubmit = () => {
        submitted.value = note.value;
      };
      return { onSubmit, submitted, note };
    },
    template: `<form class="flex gap-2" @submit.prevent="onSubmit">
      <Textarea v-model="note" aria-label="Ghi chú" name="note" />
      <button type="submit">Gửi</button>
      <output v-if="submitted !== null" data-testid="form-result">{{ submitted }}</output>
    </form>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const area = canvas.getByRole('textbox', { name: 'Ghi chú' });
    await userEvent.type(area, 'Giao giờ hành chính');
    // Nút submit ngoài textarea kích hoạt form thật, giá trị đọc qua v-model;
    // handler hiển thị kết quả ra <output> để play quan sát mà không cần spy
    // mức module. Enter trong textarea tự thân
    // xuống dòng (native), không submit.
    await userEvent.keyboard('{Enter}');
    await expect(canvas.queryByTestId('form-result')).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Gửi' }));
    await expect(canvas.getByTestId('form-result').textContent).toBe(
      'Giao giờ hành chính\n',
    );
  },
};

export const DisabledAndReadonly: Story = {
  render: () => ({
    components: { Textarea },
    template: `<div class="flex flex-col gap-2">
      <Textarea aria-label="Bị vô hiệu" disabled />
      <Textarea aria-label="Chỉ đọc" readonly model-value="KHÓA" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const disabled = canvas.getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Bị vô hiệu',
    });
    const readonly = canvas.getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Chỉ đọc',
    });
    await expect(disabled).toBeDisabled();
    await expect(disabled).toHaveValue('');
    // readonly: nhận focus, gõ phím thật nhưng giá trị không đổi (native).
    await expect(readonly).not.toBeDisabled();
    await userEvent.click(readonly);
    await userEvent.keyboard('x');
    await expect(readonly).toHaveValue('KHÓA');
  },
};

export const ModelBinding: Story = {
  // v-model chia sẻ một ref giữa hai textarea: setup của render-object cho
  // reactive scope thật (ref ngoài component tĩnh không re-render mirror).
  render: () => ({
    components: { Textarea },
    setup: () => {
      const shared = ref('');
      return { shared };
    },
    template: `<div class="flex flex-col gap-2">
      <Textarea aria-label="Nguồn" v-model="shared" />
      <Textarea aria-label="Phản chiếu" v-model="shared" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Controlled qua v-model: gõ ở một textarea, giá trị đẩy qua model và
    // hiển thị ở textarea thứ hai.
    const source = canvas.getByRole('textbox', { name: 'Nguồn' });
    const mirror = canvas.getByRole('textbox', { name: 'Phản chiếu' });
    await userEvent.type(source, 'A');
    // Cập nhật prop của mirror cần một lần re-render, đợi một frame thay vì
    // setTimeout cứng (pattern chung).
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
    components: { Textarea },
    template: `<div class="flex flex-col gap-1">
      <label for="ecoma-cover">Thư giới thiệu</label>
      <Textarea id="ecoma-cover" invalid />
      <label for="ecoma-cover-ok">Thư giới thiệu hợp lệ</label>
      <Textarea id="ecoma-cover-ok" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const invalid = canvas.getByRole('textbox', { name: 'Thư giới thiệu' });
    const valid = canvas.getByRole('textbox', {
      name: 'Thư giới thiệu hợp lệ',
    });
    // aria-invalid là tín hiệu chuẩn cho trạng thái lỗi. Viền destructive
    // không mang nghĩa một mình nhưng PHẢI khác biệt thật: pin qua computed
    // border-color (axe không kiểm tra màu viền).
    await expect(invalid).toHaveAttribute('aria-invalid', 'true');
    const invalidBorder = getComputedStyle(invalid).borderColor;
    const validBorder = getComputedStyle(valid).borderColor;
    await expect(invalidBorder).not.toBe(validBorder);
  },
};

export const LongValueRtl: Story = {
  render: () => ({
    components: { Textarea },
    setup() {
      const longValue = 'dòng\n'.repeat(50);
      return { longValue };
    },
    template: `<div class="flex flex-col gap-2">
      <Textarea aria-label="Nội dung dài" v-model="longValue" readonly />
      <div dir="rtl">
        <Textarea aria-label="العنوان بالعربية" />
      </div>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const long = canvas.getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Nội dung dài',
    });
    // Giá trị dài không mất dữ liệu: đủ 50 dòng, textarea cao thêm (wrap
    // tự nhiên) thay vì cắt.
    await expect(long.value.split('\n')).toHaveLength(51);
    await expect(long.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      24 * 6,
    );
    // RTL: hướng văn bản thật trên control, fixture tiếng Ả Rập là dữ liệu
    // người dùng mẫu (exemption cho phép).
    const rtlArea = canvas.getByRole<HTMLTextAreaElement>('textbox', {
      name: 'العنوان بالعربية',
    });
    await expect(getComputedStyle(rtlArea).direction).toBe('rtl');
  },
};
