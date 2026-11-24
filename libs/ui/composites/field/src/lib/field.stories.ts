// Stories tiêu thụ public API qua tên package đúng như một app thật,
// chứng minh consumer không cần chạm vào source path nội bộ.
//
// Tổ chức theo 5 nhóm accessibility (quy chuẩn trong
// storybook/docs/accessibility.md):
//   A. Variants & sizes: composition chuẩn, dark, mô tả dài.
//   B. Semantic & accessible names: association label/control qua context id.
//   C. Keyboard & focus: Tab thật, gõ phím thật, click label focus control,
//      không trap giữa nhiều field.
//   D. Native behavior: error hiện/ẩn, describedBy phản chiếu,
//      aria-invalid qua scope.
//   E. Accessibility edge cases: hai field trên một trang, id phân biệt,
//      không duplicate-id violation của axe.
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import {
  contrastRatio,
  darkThemeClassName,
  relativeLuminance,
  parseCssColor,
} from '@ecoma-io/ui-foundation';
import { ref } from 'vue';

import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@ecoma-io/ui-field';
import { Input } from '@ecoma-io/ui-input';

const meta = {
  title: 'Composite/Field',
  component: Field,
  tags: ['autodocs'],
} satisfies Meta<typeof Field>;

export default meta;
type Story = StoryObj<typeof meta>;

const raf = () =>
  new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve(null);
    });
  });

// ─── A. Variants & sizes ─────────────────────────────────────────────────────

export const Composition: Story = {
  render: () => ({
    components: { Field, FieldLabel, FieldDescription, Input },
    template: `
      <div class="bg-background p-4 flex flex-col gap-4">
        <Field>
          <template #default="{ id, describedBy, invalid }">
            <FieldLabel>Địa chỉ email</FieldLabel>
            <Input
              :id="id"
              type="email"
              placeholder="ban@congty.vn"
              :aria-describedby="describedBy"
              :aria-invalid="invalid || undefined"
            />
            <FieldDescription>Dùng email công ty để nhận hoá đơn.</FieldDescription>
          </template>
        </Field>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox')).toHaveAccessibleName(
      'Địa chỉ email',
    );
    await expect(canvas.getByText('Dùng email công ty để nhận hoá đơn.')).toBe(
      canvasElement.querySelector('p'),
    );
  },
};

export const DarkTheme: Story = {
  render: () => ({
    components: { Field, FieldLabel, FieldError, Input },
    setup: () => ({ darkThemeClassName }),
    template: `
      <div :class="[darkThemeClassName, 'bg-background', 'text-foreground', 'p-4']">
        <Field invalid>
          <template #default="{ id, describedBy, invalid }">
            <FieldLabel>Trong dark theme</FieldLabel>
            <Input
              :id="id"
              :aria-describedby="describedBy"
              :aria-invalid="invalid || undefined"
            />
            <FieldError error="Lỗi hiển thị trong dark" />
          </template>
        </Field>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    // Guard chống wrapper hỏng: nền story phải thật sự là giá trị DARK
    // (luminance thấp); nếu class `.dark` không áp dụng thì coverage dark
    // mất lặng lẽ. So luminance, không hardcode giá trị token.
    const wrapper = canvasElement.querySelector('div');
    if (!wrapper) {
      throw new Error('DarkTheme story must render a wrapper <div>');
    }
    const background = parseCssColor(getComputedStyle(wrapper).backgroundColor);
    if (!background) {
      throw new Error('DarkTheme wrapper background unparseable');
    }
    await expect(relativeLuminance(background) < 0.25).toBe(true);
    // Lỗi vẫn đọc được trong dark: axe color-contrast phủ toàn story.
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert').textContent.trim()).toContain(
      'Lỗi hiển thị trong dark',
    );
  },
};

// ─── B. Semantic & accessible names ──────────────────────────────────────────

export const Association: Story = {
  render: () => ({
    components: { Field, FieldLabel, Input },
    template: `
      <div class="bg-background p-4">
        <Field>
          <template #default="{ id, describedBy, invalid }">
            <FieldLabel>Họ và tên</FieldLabel>
            <Input
              :id="id"
              :aria-describedby="describedBy"
              :aria-invalid="invalid || undefined"
            />
          </template>
        </Field>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('textbox');
    // label[for] trúng đúng id của control: association do Field cấp id
    // duy nhất, consumer không tự đặt id (1.3.1, 4.1.2).
    const label = canvasElement.querySelector('label');
    await expect(label?.getAttribute('for')).toBe(input.getAttribute('id'));
    await expect(input).toHaveAccessibleName('Họ và tên');
    label?.click();
    await expect(document.activeElement).toBe(input);
  },
};

// ─── C. Keyboard & focus ─────────────────────────────────────────────────────

export const KeyboardTyping: Story = {
  render: () => ({
    components: { Field, FieldLabel, Input },
    template: `
      <div class="bg-background p-4 flex flex-col gap-4">
        <Field>
          <template #default="{ id, describedBy, invalid }">
            <FieldLabel>Mã đơn hàng</FieldLabel>
            <Input
              :id="id"
              :aria-describedby="describedBy"
              :aria-invalid="invalid || undefined"
            />
          </template>
        </Field>
        <Field>
          <template #default="{ id, describedBy, invalid }">
            <FieldLabel>Ghi chú</FieldLabel>
            <Input
              :id="id"
              :aria-describedby="describedBy"
              :aria-invalid="invalid || undefined"
            />
          </template>
        </Field>
        <input aria-label="Ngoài field" data-testid="outside" />
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const first = canvas.getByRole('textbox', { name: 'Mã đơn hàng' });
    const second = canvas.getByRole('textbox', { name: 'Ghi chú' });
    await userEvent.tab();
    await expect(first).toHaveFocus();
    // Focus-visible thật: outline 2px solid màu ring (pattern Input), đạt
    // non-text 3:1 trên nền; assert CẢ màu ring qua contrastRatio, không chỉ
    // style/width, vì xóa focus-visible:outline-ring sẽ rơi về currentColor
    // vẫn solid 2px nên chỉ-ratio không bắt được.
    await raf();
    await Promise.all(first.getAnimations().map((a) => a.finished));
    const style = getComputedStyle(first);
    await expect(style.outlineStyle).toBe('solid');
    await expect(style.outlineWidth).toBe('2px');
    const ring = parseCssColor(style.outlineColor);
    const wrapper = canvasElement.querySelector('div');
    if (!wrapper) {
      throw new Error('KeyboardTyping story must render a wrapper <div>');
    }
    const groupBackground = parseCssColor(
      getComputedStyle(wrapper).backgroundColor,
    );
    if (!ring || !groupBackground) {
      throw new Error(
        `Focus ring colors unparseable: ${style.outlineColor} / ${getComputedStyle(wrapper).backgroundColor}`,
      );
    }
    await expect(
      contrastRatio(ring, groupBackground) >= 3,
      `focus ring contrast ${contrastRatio(ring, groupBackground)} >= 3`,
    ).toBe(true);
    // Gõ phím thật đi vào control đang focus; Tab chuyển sang field kế tiếp.
    await userEvent.keyboard('ECO-2026');
    await expect(first).toHaveValue('ECO-2026');
    await userEvent.tab();
    await expect(second).toHaveFocus();
    // Tab vượt field cuối RỜI nhóm (2.1.2); Shift+Tab quay lại đúng field.
    await userEvent.tab();
    await expect(document.activeElement).toBe(canvas.getByTestId('outside'));
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await expect(second).toHaveFocus();
  },
};

// ─── D. Native behavior ──────────────────────────────────────────────────────

export const ErrorAnnouncement: Story = {
  render: () => ({
    components: { Field, FieldLabel, FieldError, Input },
    setup() {
      const error = ref<string | undefined>('Số điện thoại không hợp lệ');
      const clearError = () => {
        error.value = undefined;
      };
      return { error, clearError };
    },
    template: `
      <div class="bg-background p-4">
        <Field :invalid="error !== undefined">
          <template #default="{ id, describedBy, invalid }">
            <FieldLabel>Số điện thoại</FieldLabel>
            <Input
              :id="id"
              :aria-describedby="describedBy"
              :aria-invalid="invalid || undefined"
            />
            <FieldError :error="error" />
            <button
              type="button"
              data-testid="clear-error"
              @click="clearError"
            >
              Xoá lỗi
            </button>
          </template>
        </Field>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('textbox');
    // Lỗi hiển thị: role=alert, id dẫn xuất, aria-describedby trỏ đúng tới
    // text lỗi (3.3.1; điều kiện để Input "Một phần" được Field khép kín).
    const alert = canvas.getByRole('alert');
    await expect(alert.getAttribute('id')).toBe(
      `${input.getAttribute('id')}-error`,
    );
    const described = input.getAttribute('aria-describedby') ?? '';
    await expect(described).toContain(alert.getAttribute('id') ?? '');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    // Xoá lỗi: message biến mất (empty render) VÀ describedBy gỡ id lỗi
    // để không có IDREF treo; aria-invalid cũng reset theo scope.
    await userEvent.click(canvas.getByTestId('clear-error'));
    await raf();
    await expect(
      within(document.body).queryByRole('alert'),
    ).not.toBeInTheDocument();
    await expect(input.getAttribute('aria-describedby') ?? '').not.toContain(
      '-error',
    );
    await expect(input.getAttribute('aria-invalid')).toBeNull();
  },
};

// ─── E. Accessibility edge cases ─────────────────────────────────────────────

export const MultipleFields: Story = {
  render: () => ({
    components: { Field, FieldLabel, FieldDescription, FieldError, Input },
    template: `
      <div class="bg-background p-4 flex flex-col gap-4">
        <Field invalid>
          <template #default="{ id, describedBy, invalid }">
            <FieldLabel>Email</FieldLabel>
            <Input
              :id="id"
              :aria-describedby="describedBy"
              :aria-invalid="invalid || undefined"
            />
            <FieldDescription>Email cá nhân.</FieldDescription>
            <FieldError error="Email bị trùng" />
          </template>
        </Field>
        <Field>
          <template #default="{ id, describedBy, invalid }">
            <FieldLabel>Số điện thoại</FieldLabel>
            <Input
              :id="id"
              :aria-describedby="describedBy"
              :aria-invalid="invalid || undefined"
            />
            <FieldDescription>Số di động.</FieldDescription>
          </template>
        </Field>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const email = canvas.getByRole('textbox', { name: 'Email' });
    const phone = canvas.getByRole('textbox', { name: 'Số điện thoại' });
    await expect(email.getAttribute('id')).not.toBe(phone.getAttribute('id'));
    const emailLabel = canvasElement.querySelectorAll('label')[0];
    const phoneLabel = canvasElement.querySelectorAll('label')[1];
    await expect(emailLabel?.getAttribute('for')).toBe(
      email.getAttribute('id'),
    );
    await expect(phoneLabel?.getAttribute('for')).toBe(
      phone.getAttribute('id'),
    );
    // Tab order theo thứ tự DOM; axe duplicate-id toàn story phủ violation.
    await userEvent.tab();
    await expect(email).toHaveFocus();
    await userEvent.tab();
    await expect(phone).toHaveFocus();
  },
};
