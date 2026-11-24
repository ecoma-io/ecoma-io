// Stories tiêu thụ public API qua tên package đúng như một app thật,
// chứng minh consumer không cần chạm vào source path nội bộ.
//
// Tổ chức theo 5 nhóm accessibility (quy chuẩn trong
// storybook/docs/accessibility.md) vì Badge PHI TƯƠNG TÁC nên nhóm keyboard
// thu hẹp thành chứng minh "không phải tab stop" (ma trận giải thích N/A).
//   A. Variants & sizes            : 4 biến thể, dark, label dài.
//   B. Semantic & accessible names : text là nội dung đọc được, không role.
//   C. Keyboard & focus            : Tab KHÔNG dừng ở badge (phi tương tác).
//   D. Native behavior             : span thuần, không role/không sự kiện.
//   E. Accessibility edge cases    : contrast đo trên computed, âm tính role.
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import {
  contrastRatio,
  darkThemeClassName,
  parseCssColor,
  relativeLuminance,
} from '@ecoma-io/ui-foundation';

import { Badge } from '@ecoma-io/ui-badge';

const meta = {
  title: 'Primitives/Badge',
  component: Badge,
  tags: ['autodocs'],
  argTypes: {
    variant: {
      control: 'select',
      options: ['default', 'secondary', 'destructive', 'outline'],
      description: 'Biến thể màu của Badge.',
    },
  },
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

// ─── A. Variants & sizes ─────────────────────────────────────────────────────

export const Variants: Story = {
  render: () => ({
    components: { Badge },
    template: `
      <div class="flex flex-wrap gap-2 bg-background p-4">
        <Badge>Mới</Badge>
        <Badge variant="secondary">Nháp</Badge>
        <Badge variant="destructive">Lỗi</Badge>
        <Badge variant="outline">Đã lưu trữ</Badge>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Mọi biến thể render text thật để phân biệt bằng nhãn, không chỉ màu
    // (1.4.1 Use of Color).
    for (const label of ['Mới', 'Nháp', 'Lỗi', 'Đã lưu trữ']) {
      await expect(canvas.getByText(label)).toBeDefined();
    }
  },
};

export const DarkTheme: Story = {
  render: () => ({
    components: { Badge },
    setup: () => ({ darkThemeClassName }),
    template: `
      <div :class="[darkThemeClassName, 'bg-background', 'text-foreground', 'p-4']">
        <Badge>Mới</Badge>
        <Badge variant="secondary">Nháp</Badge>
        <Badge variant="destructive">Lỗi</Badge>
        <Badge variant="outline">Đã lưu trữ</Badge>
      </div>
    `,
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

export const TextIsTheName: Story = {
  render: () => ({
    components: { Badge },
    template: `
      <div class="flex items-center gap-2">
        <span>Đơn hàng #42</span>
        <Badge variant="destructive">Quá hạn</Badge>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Badge không thêm role cũng không thêm name riêng: nội dung text là toàn
    // bộ thông tin AT đọc được, và text NẰM TRONG accessible name của badge.
    const badge = canvas.getByText('Quá hạn');
    await expect(badge).toBeInTheDocument();
    await expect(badge).toHaveTextContent('Quá hạn');
    // Badge không thêm role/name riêng: KHÔNG có attribute nào ghi đè tên
    // (role/aria-label/labelledby/title/aria-hidden); AT đọc nội dung text
    // bên trong, không có kênh tên nào khác.
    for (const attr of [
      'role',
      'aria-label',
      'aria-labelledby',
      'title',
      'aria-hidden',
    ]) {
      await expect(badge.hasAttribute(attr)).toBe(false);
    }
  },
};

// ─── C. Keyboard & focus ─────────────────────────────────────────────────────

export const NotATabStop: Story = {
  render: () => ({
    components: { Badge },
    template: `
      <div class="flex flex-col gap-2 bg-background p-4">
        <button type="button">Trước badge</button>
        <Badge>Nhãn phi tương tác</Badge>
        <button type="button">Sau badge</button>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Badge PHI TƯƠNG TÁC không được thành tab stop: một Tab duy nhất nhảy
    // QUA badge từ button đầu tới button cuối (2.1.1 keyboard thuộc control,
    // badge chỉ là nhãn); chứng minh ngược lại "keyboard story" của element
    // không tương tác.
    const buttons = canvas.getAllByRole('button');
    const first = buttons[0];
    const last = buttons[1];
    if (!first || !last) {
      throw new Error('NotATabStop story must render exactly two buttons');
    }
    await userEvent.tab();
    await expect(document.activeElement).toBe(first);
    await userEvent.tab();
    await expect(document.activeElement).toBe(last);
  },
};

// ─── D. Native behavior ──────────────────────────────────────────────────────

export const PlainSpan: Story = {
  render: () => ({
    components: { Badge },
    template: '<Badge data-testid="plain-badge" id="status-plain">Nhãn</Badge>',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const badge = canvas.getByTestId('plain-badge');
    // Span thuần: KHÔNG role ARIA, KHÔNG tabindex, KHÔNG hoạt động như control;
    // thông tin trạng thái mang qua text, không qua vai trò widget.
    await expect(badge.tagName).toBe('SPAN');
    await expect(badge.getAttribute('role')).toBeNull();
    await expect(badge.getAttribute('tabindex')).toBeNull();
    await expect(badge.getAttribute('id')).toBe('status-plain');
  },
};

// ─── E. Accessibility edge cases ─────────────────────────────────────────────

export const VariantContrast: Story = {
  render: () => ({
    components: { Badge },
    template: `
      <div class="flex flex-wrap gap-2 bg-background p-4">
        <Badge data-testid="b-default">Mới</Badge>
        <Badge variant="secondary" data-testid="b-secondary">Nháp</Badge>
        <Badge variant="destructive" data-testid="b-destructive">Lỗi</Badge>
        <Badge variant="outline" data-testid="b-outline">Lưu</Badge>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const wrapper = canvasElement.querySelector('div');
    if (!wrapper) {
      throw new Error('VariantContrast story must render a wrapper <div>');
    }
    const wrapperBg = parseCssColor(getComputedStyle(wrapper).backgroundColor);
    if (!wrapperBg) {
      throw new Error('VariantContrast wrapper background unparseable');
    }
    // Đo TRỰC TIẾP trên computed style của từng badge: cặp nền/chữ badge phải
    // đạt ≥4.5:1 (1.4.3); bằng chứng cấp primitive bổ sung cho ma trận token
    // của Foundation (nguồn sự thật vẫn là ContrastMatrix).
    for (const testId of ['b-default', 'b-secondary', 'b-destructive']) {
      const badge = canvas.getByTestId(testId);
      const bg = parseCssColor(getComputedStyle(badge).backgroundColor);
      const fg = parseCssColor(getComputedStyle(badge).color);
      if (!bg || !fg) {
        throw new Error(`${testId}: unparseable badge colors`);
      }
      const ratio = contrastRatio(bg, fg);
      await expect(
        ratio,
        `${testId} contrast >= 4.5:1 (measured ${ratio.toFixed(3)})`,
      ).toBeGreaterThanOrEqual(4.5);
    }
    // outline không tự đặt nền: chữ trên nền wrapper, cặp đó cũng phải đạt.
    const outline = canvas.getByTestId('b-outline');
    const outlineFg = parseCssColor(getComputedStyle(outline).color);
    if (!outlineFg) {
      throw new Error('b-outline: unparseable text color');
    }
    const ratio = contrastRatio(wrapperBg, outlineFg);
    await expect(
      ratio,
      `outline contrast >= 4.5:1 (measured ${ratio.toFixed(3)})`,
    ).toBeGreaterThanOrEqual(4.5);
  },
};

// Nhãn localization dài: whitespace-nowrap là chủ đích (badge ngắn, tràn
// ngang thay vì cao thêm), pin hành vi computed thay vì chỉ hope class
// không bị xoá.
export const LongLocalizedLabel: Story = {
  render: () => ({
    components: { Badge },
    template: '<Badge>Trạng thái cần xem xét kỹ lưỡng</Badge>',
  }),
  play: async ({ canvasElement }) => {
    const badge = within(canvasElement).getByText(
      'Trạng thái cần xem xét kỹ lưỡng',
    );
    await expect(getComputedStyle(badge).whiteSpace).toBe('nowrap');
    await expect(badge.textContent).toHaveLength(
      'Trạng thái cần xem xét kỹ lưỡng'.length,
    );
  },
};
