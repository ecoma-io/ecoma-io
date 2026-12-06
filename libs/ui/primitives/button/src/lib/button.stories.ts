// Stories tiêu thụ public API qua tên package đúng như một app thật,
// chứng minh consumer không cần chạm vào source path nội bộ.
//
// Tổ chức theo 5 nhóm accessibility v0.41.0 :
//   A. Variants & sizes            : mọi biến thể/size, dark, icon, label dài.
//   B. Semantic & accessible names : aria-label/labelledby, icon trang trí.
//   C. Keyboard & focus            : Tab/Enter/Space thật, focus-visible, trap.
//   D. Native behavior             : type/submit/reset, disabled, attr/ARIA.
//   E. Accessibility edge cases    : label-in-name, âm tính, target size.
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import {
  compositeOver,
  contrastRatio,
  darkThemeClassName,
  parseCssColor,
  relativeLuminance,
} from '@workspace/ui-foundation';
import { Button } from '@workspace/ui-button';
import { Plus } from '@lucide/vue';

const meta = {
  title: 'Primitives/Button',
  component: Button,
  tags: ['autodocs'],
  argTypes: {
    variant: {
      control: 'select',
      options: [
        'default',
        'secondary',
        'destructive',
        'outline',
        'ghost',
        'link',
      ],
      description: 'Biến thể hình thái của Button.',
    },
    size: {
      control: 'select',
      options: ['default', 'sm', 'lg', 'icon', 'icon-sm', 'icon-lg'],
      description: 'Kích thước của Button.',
    },
    type: {
      control: 'select',
      options: ['button', 'submit', 'reset'],
      description: 'Kiểu native của phần tử <button>.',
    },
  },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

// ─── A. Variants & sizes ─────────────────────────────────────────────────────

// Click đếm qua listener DOM trong play thay vì spy @click: printer snippet
// của Storybook 11 không khai báo được spy module-scope tham chiếu từ setup.
export const Default: Story = {
  render: () => ({
    components: { Button },
    template: '<Button>Default</Button>',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button');
    let clickCount = 0;
    button.addEventListener('click', () => {
      clickCount += 1;
    });

    // Render đúng native <button>, type mặc định 'button' (không submit form).
    await expect(button.tagName).toBe('BUTTON');
    await expect(button).toHaveAttribute('type', 'button');

    // Có thể focus bằng Tab, sau đó Enter và Space kích hoạt click, đúng
    // hành vi activation của native button trong trình duyệt thật.
    await userEvent.tab();
    await expect(document.activeElement).toBe(button);

    await userEvent.keyboard('{Enter}');
    await expect(clickCount).toBe(1);

    await userEvent.keyboard(' ');
    await expect(clickCount).toBe(2);
  },
};
export const Secondary: Story = {
  render: () => ({
    components: { Button },
    template: '<Button variant="secondary">Lưu nháp</Button>',
  }),
};
export const Destructive: Story = {
  render: () => ({
    components: { Button },
    template: '<Button variant="destructive">Xoá vĩnh viễn</Button>',
  }),
};
export const Outline: Story = {
  render: () => ({
    components: { Button },
    template: '<Button variant="outline">Tải lại</Button>',
  }),
};
export const Ghost: Story = {
  render: () => ({
    components: { Button },
    template: '<Button variant="ghost">Bỏ qua</Button>',
  }),
};
// Variant 'link' chỉ là <button> được style như link (role vẫn là button,
// không phải anchor), dùng cho action JS không điều hướng URL. Điều hướng
// trang thật thì render <a>, không phải Button. API không có polymorphism
// (xem button.variants.ts).
export const LinkStyled: Story = {
  render: () => ({
    components: { Button },
    template: '<Button variant="link">Xem thêm</Button>',
  }),
};

export const Small: Story = {
  render: () => ({
    components: { Button },
    template: '<Button size="sm">Nhỏ</Button>',
  }),
};
export const Large: Story = {
  render: () => ({
    components: { Button },
    template: '<Button size="lg">Lớn</Button>',
  }),
};

export const IconSmall: Story = {
  render: () => ({
    components: { Button },
    template: '<Button size="icon-sm" aria-label="Add item">+</Button>',
  }),
};

export const IconOnly: Story = {
  render: () => ({
    components: { Button },
    template: '<Button size="icon" aria-label="Add item">+</Button>',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button');
    // Icon-only bắt buộc có accessible name qua aria-label; ký hiệu '+'
    // trong content không bị đọc ra (aria-label ghi đè toàn bộ name).
    await expect(button).toHaveAccessibleName('Add item');
    await expect(button.textContent).not.toBe('');
  },
};

export const IconLarge: Story = {
  render: () => ({
    components: { Button },
    template: '<Button size="icon-lg" aria-label="Add item">+</Button>',
  }),
};

// Icon ghép qua default slot; khoảng cách icon–chữ do class `gap-*` theo size.
export const WithIcon: Story = {
  render: () => ({
    components: { Button, Plus },
    template: '<Button><Plus class="size-4" />Thêm</Button>',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button');
    // Icon trang trí (SVG không có text/title) không được cộng vào accessible
    // name, đúng bằng label text, không thừa.
    await expect(button).toHaveAccessibleName('Thêm');
  },
};

export const DarkTheme: Story = {
  render: () => ({
    components: { Button },
    setup: () => ({ darkThemeClassName }),
    template: `
      <div :class="[darkThemeClassName, 'bg-background', 'text-foreground', 'p-4']">
        <Button>Action</Button>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    // Guard chống wrapper hỏng: nền của story phải thật sự là giá trị DARK
    // (luminance thấp); nếu class `.dark` không áp dụng, nền vẫn sáng và
    // story "dark" mất coverage lặng lẽ. So luminance thay vì hardcode giá
    // trị token (nguồn sự thật là Foundation).
    const canvas = within(canvasElement);
    const wrapper = canvasElement.querySelector('div');
    if (!wrapper) {
      throw new Error('DarkTheme story must render a wrapper <div>');
    }
    const background = parseCssColor(getComputedStyle(wrapper).backgroundColor);
    if (!background) {
      throw new Error('DarkTheme wrapper background unparseable');
    }
    await expect(
      relativeLuminance(background) < 0.25,
      'dark theme wrapper renders a dark background',
    ).toBe(true);
    await expect(canvas.getByRole('button')).toHaveAccessibleName('Action');
  },
};

export const HoverContrast: Story = {
  render: () => ({
    components: { Button },
    template: `
      <div class="flex flex-wrap gap-2 bg-background p-4">
        <Button variant="default">Default</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="destructive">Destructive</Button>
        <Button variant="outline">Outline</Button>
        <Button variant="ghost">Ghost</Button>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    // Phát hiện trạng thái hover THẬT: userEvent của vitest/browser điều
    // khiển chuột qua CDP nên kích hoạt đúng pseudo-class :hover của CSS
    // (userEvent của storybook/test chỉ dispatch event tổng hợp, không bật
    // :hover). Nền hover có alpha (bg-primary/90 v.v.) phải composite với
    // nền thực tế phía dưới trước khi so ngưỡng; đúng hợp đồng của
    // contrastRatio/compositeOver từ Foundation.
    const { userEvent: realUserEvent } = await import('vitest/browser');
    const canvas = within(canvasElement);
    const wrapper = canvasElement.querySelector('div');
    if (!wrapper) {
      throw new Error('HoverContrast story must render a wrapper <div>');
    }
    const backdrop = parseCssColor(getComputedStyle(wrapper).backgroundColor);
    if (!backdrop) {
      throw new Error('HoverContrast wrapper background unparseable');
    }
    // link không nằm trong đo: hover:underline không đổi màu nền (1.4.1:
    // link phân biệt bằng gạch dưới, không phải màu).
    for (const name of [
      'Default',
      'Secondary',
      'Destructive',
      'Outline',
      'Ghost',
    ]) {
      const button = canvas.getByRole('button', { name });
      await realUserEvent.hover(button);
      const hoverBg = parseCssColor(getComputedStyle(button).backgroundColor);
      const hoverFg = parseCssColor(getComputedStyle(button).color);
      if (!hoverBg || !hoverFg) {
        throw new Error(`${name}: unparseable hover colors`);
      }
      const opaque = compositeOver(hoverBg, backdrop);
      if (opaque.alpha < 1) {
        throw new Error(`${name}: hover background still translucent`);
      }
      const ratio = contrastRatio(opaque, hoverFg);
      await expect(
        ratio,
        `${name} hover text contrast >= 4.5:1 (measured ${ratio.toFixed(3)})`,
      ).toBeGreaterThanOrEqual(4.5);
    }
    // Trả con trỏ về wrapper (nền trống, không hover style): vị trí pointer
    // là trạng thái toàn cục giữa các story; bỏ nó đè lên story khác sẽ
    // bật :hover lặng lẽ và làm axe color-contrast đo nhầm trạng thái hover.
    await realUserEvent.hover(wrapper);
  },
};

// ─── B. Semantic & accessible names ──────────────────────────────────────────

export const AriaLabelledby: Story = {
  render: () => ({
    components: { Button },
    template: `
      <div>
        <p id="delete-account-heading" class="mb-2 text-sm">
          Xoá tài khoản vĩnh viễn
        </p>
        // Không tách 'Xoá' sang dòng riêng: Vue template giữ nguyên khoảng
        // trắng trong content, textContent phải là 'Xoá' chính xác.
        <Button variant="destructive" aria-labelledby="delete-account-heading">Xoá</Button>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button');
    // Accessible name lấy từ phần tử được aria-labelledby tham chiếu, không
    // phải content của button. Text hiển thị 'Xoá' nằm trong name, khớp
    // 2.5.3 Label in Name (axe label-content-name-mismatch sẽ bắt nếu ngược).
    await expect(button).toHaveAccessibleName('Xoá tài khoản vĩnh viễn');
    await expect(button.textContent).toBe('Xoá');
  },
};

// ─── C. Keyboard & focus ─────────────────────────────────────────────────────

// Nhóm control thật: Tab đi đúng thứ tự DOM, indicator focus-visible render
// thật (outline 2px màu ring, đo trên computed style), Tab lần 4 thoát khỏi
// nhóm (không keyboard trap), Shift+Tab đảo chiều dự đoán được.
export const KeyboardNavigation: Story = {
  render: () => ({
    components: { Button },
    template: `
      <div class="flex gap-2 bg-background p-4">
        <Button>First</Button>
        <Button>Second</Button>
        <Button>Third</Button>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = canvasElement.querySelector('div');
    if (!group) {
      throw new Error('KeyboardNavigation story must render a group <div>');
    }
    const buttons = canvas.getAllByRole('button');
    await expect(buttons.length).toBe(3);
    const first = buttons[0];
    if (!first) {
      throw new Error(
        'KeyboardNavigation story must render at least 3 buttons',
      );
    }

    await userEvent.tab();
    await expect(document.activeElement).toBe(first);

    // transition-colors (gồm cả outline-color trong TW v4) animate màu ring
    // ~150ms sau khi focus; đọc computed style ngay sẽ bắt giá trị đầu
    // (currentColor). Chờ ĐẶT ĐỊNH qua Web Animations API, không sleep cứng:
    // một frame cho style recalc khởi phát transition, rồi await `finished`
    // của mọi animation đang chạy (rỗng nếu không có transition).
    await new Promise((resolve) => {
      requestAnimationFrame(resolve);
    });
    await Promise.all(
      first.getAnimations().map((animation) => animation.finished),
    );

    const focused = getComputedStyle(first);
    await expect(focused.outlineStyle).toBe('solid');
    await expect(focused.outlineWidth).toBe('2px');
    const ring = parseCssColor(focused.outlineColor);
    const groupBackground = parseCssColor(
      getComputedStyle(group).backgroundColor,
    );
    if (!ring || !groupBackground) {
      throw new Error(
        `Focus ring colors unparseable: ${focused.outlineColor} / ${getComputedStyle(group).backgroundColor}`,
      );
    }
    await expect(
      contrastRatio(ring, groupBackground) >= 3,
      `focus ring contrast ${contrastRatio(ring, groupBackground)} >= 3`,
    ).toBe(true);

    await userEvent.tab();
    await expect(document.activeElement).toBe(buttons[1]);
    await userEvent.tab();
    await expect(document.activeElement).toBe(buttons[2]);

    // Tab vượt phần tử cuối phải rời nhóm, không keyboard trap (2.1.2).
    await userEvent.tab();
    await expect(buttons.includes(document.activeElement as HTMLElement)).toBe(
      false,
    );

    // Shift+Tab quay lại đúng phần tử cuối (focus order dự đoán được, 2.4.3).
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await expect(document.activeElement).toBe(buttons[2]);
  },
};

// ─── D. Native behavior ──────────────────────────────────────────────────────

// Disabled không thực thi click callback. Dùng HTMLElement.click() thay vì
// userEvent.click: class `disabled:pointer-events-none` của Button khiến
// user-event từ chối click, còn .click() mô phỏng đúng hành vi trình duyệt
// (button disabled chặn activation nên không phát sinh click event).
// Click đếm qua listener DOM thay vì spy module-scope (snippet printer không
// khai báo được tham chiếu setup kiểu đó).
export const Disabled: Story = {
  render: () => ({
    components: { Button },
    template: '<Button disabled>Disabled</Button>',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button');
    let clickCount = 0;
    button.addEventListener('click', () => {
      clickCount += 1;
    });
    button.click();
    await expect(clickCount).toBe(0);
    await expect(button).toBeDisabled();
  },
};

// Sound foundation: click thật (pointer qua userEvent) và keyboard (Enter)
// đều phải lập lịch oscillator qua AudioContext; button disabled thì không
// sinh click event nên phải im lặng. Đếm qua patch createOscillator trên
// prototype (restore trong finally); chờ 70ms giữa hai activation để thoát
// cửa sổ throttle 60ms/preset của sound foundation.
export const ClickSound: Story = {
  render: () => ({
    components: { Button },
    template: `
      <div class="flex gap-2">
        <Button data-testid="sound-enabled">Sound</Button>
        <Button disabled data-testid="sound-disabled">Silent</Button>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const proto = window.AudioContext.prototype;
    const original = proto.createOscillator.bind(proto);
    let scheduled = 0;
    proto.createOscillator = function patchedCreateOscillator() {
      scheduled += 1;
      return original();
    };
    const settle = () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, 70);
      });
    try {
      const enabled = canvas.getByTestId('sound-enabled');
      await settle();
      await userEvent.click(enabled);
      await expect(scheduled).toBeGreaterThan(0);
      const afterPointerClick = scheduled;
      await settle();
      enabled.focus();
      await userEvent.keyboard('{Enter}');
      await expect(scheduled).toBeGreaterThan(afterPointerClick);
      const afterKeyboard = scheduled;
      const disabled = canvas.getByTestId('sound-disabled');
      disabled.click();
      await expect(scheduled).toBe(afterKeyboard);
    } finally {
      proto.createOscillator = original;
    }
  },
};

// Button trong <form>: type mặc định không submit, type 'submit' submit đúng
// hành vi native. Đếm submit event ngay trên form (kèm preventDefault để
// browser không điều hướng khỏi iframe).
export const FormSubmission: Story = {
  render: () => ({
    components: { Button },
    template: `
      <form class="flex gap-2">
        <Button>Cancel</Button>
        <Button type="submit">Save</Button>
      </form>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const form = canvasElement.querySelector('form');
    if (!form) {
      throw new Error('FormSubmission story must render a <form> element');
    }
    let submitCount = 0;
    const onSubmit = (event: Event) => {
      event.preventDefault();
      submitCount += 1;
    };
    form.addEventListener('submit', onSubmit);
    try {
      const cancel = canvas.getByRole('button', { name: 'Cancel' });
      const save = canvas.getByRole('button', { name: 'Save' });
      await userEvent.click(cancel);
      await expect(submitCount).toBe(0);
      await userEvent.click(save);
      await expect(submitCount).toBe(1);
    } finally {
      form.removeEventListener('submit', onSubmit);
    }
  },
};

// type='reset' đưa form về trạng thái ban đầu đúng hành vi native.
export const FormReset: Story = {
  render: () => ({
    components: { Button },
    template: `
      <form class="flex gap-2">
        <input
          class="rounded border border-input px-2 text-sm"
          value="nháp"
          aria-label="Nháp nội dung"
        />
        <Button type="reset">Đặt lại</Button>
      </form>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvasElement.querySelector('input');
    if (!input) {
      throw new Error('FormReset story must render an <input> element');
    }
    await userEvent.type(input, ' đã sửa');
    await expect(input.value).toBe('nháp đã sửa');
    await userEvent.click(canvas.getByRole('button', { name: 'Đặt lại' }));
    await expect(input.value).toBe('nháp');
  },
};

// Native attributes được truyền đúng qua attr fallthrough của Vue vào phần
// tử <button> gốc, kiểm tra qua DOM semantics (không phải class hay markup).
export const NativeAttributes: Story = {
  render: () => ({
    components: { Button },
    template:
      '<Button name="publish" value="v1" aria-label="Publish article">Publish</Button>',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button');
    await expect(button).toHaveAttribute('name', 'publish');
    await expect(button).toHaveAttribute('value', 'v1');
    await expect(button).toHaveAccessibleName('Publish article');
  },
};

// Trạng thái ARIA forward nguyên vẹn qua attr fallthrough (4.1.2); Button
// không chặn hay ghi đè attr ARIA của consumer.
export const AriaStateForwarding: Story = {
  render: () => ({
    components: { Button },
    template: '<Button :aria-pressed="false">Bật chế độ</Button>',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(button).toHaveAccessibleName('Bật chế độ');
  },
};

// ─── E. Accessibility edge cases ─────────────────────────────────────────────

// Nội dung localization dài (tiếng Việt có dấu): whitespace-nowrap là chủ đích
// thiết kế (label không xuống dòng, overflow sang ngang thay vì cao thêm),
// ghim hành vi computed thay vì chỉ hope class không bị xoá.
export const LongLocalizedLabel: Story = {
  render: () => ({
    components: { Button },
    template: '<Button>Thêm vào giỏ hàng và thanh toán ngay bây giờ</Button>',
  }),
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button');
    await expect(getComputedStyle(button).whiteSpace).toBe('nowrap');
    // Một dòng duy nhất: cao đúng bằng chiều cao size mặc định (h-9), chữ dài
    // chỉ làm rộng thêm, không wrap, không cắt dọc.
    const { height } = button.getBoundingClientRect();
    await expect(height).toBeCloseTo(36, 0);
  },
};

// 2.5.3 Label in Name: aria-label chứa đúng text hiển thị.
export const LabelInName: Story = {
  render: () => ({
    components: { Button },
    template:
      '<Button variant="destructive" aria-label="Xoá vĩnh viễn">Xoá</Button>',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button');
    await expect(button.textContent).toBe('Xoá');
    await expect(button).toHaveAccessibleName('Xoá vĩnh viễn');
  },
};

// 2.5.8 Target Size (Minimum): mọi size, kể cả icon-only, ≥24×24 CSS px.
export const TargetSize: Story = {
  render: () => ({
    components: { Button },
    template: `
      <div class="flex flex-wrap items-center gap-2">
        <Button>Mặc định</Button>
        <Button size="sm">Nhỏ</Button>
        <Button size="lg">Lớn</Button>
        <Button size="icon" aria-label="Thêm">Thêm</Button>
        <Button size="icon-sm" aria-label="Bớt">Bớt</Button>
        <Button size="icon-lg" aria-label="Sửa">Sửa</Button>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const buttons = canvas.getAllByRole('button');
    await expect(buttons.length).toBe(6);
    for (const button of buttons) {
      const { width, height } = button.getBoundingClientRect();
      await expect(width >= 24, `${button.textContent} width ${width}`).toBe(
        true,
      );
      await expect(height >= 24, `${button.textContent} height ${height}`).toBe(
        true,
      );
    }
  },
};

// Âm tính cố ý (WCAG 4.1.2): icon-only KHÔNG có accessible name, vì icon SVG
// thuần không sinh name (trái với ký hiệu '+' vốn tự thành name), đúng lỗi
// `button-name` của axe trong thực tế. axe bị tắt RIÊNG ở story này vì
// violation là kết quả mong đợi (quy chuẩn: cấm 'off' ở meta/preview, chỉ
// story âm tính được phép, kèm assertion chứng minh lỗi).
export const IconOnlyUnnamed: Story = {
  parameters: { a11y: { test: 'off' } },
  render: () => ({
    components: { Button, Plus },
    template: '<Button size="icon"><Plus class="size-4" /></Button>',
  }),
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button');
    await expect(button).toHaveAccessibleName('');
  },
};

// prefers-reduced-motion: reduce, motion-reduce:transition-none phải hạ bỏ
// transition màu + scale nhấn. Vitest/browser không có page.emulateMedia, nhưng
// iframe test expose một CDP session (cdp() từ vitest/browser): gửi
// Emulation.setEmulatedMedia để bật media query thật của Chromium. Assert
// transition-PROPERTY (không phải duration): `transition-none` của Tailwind
// chỉ set property:none và vẫn để duration của `transition` (duration-micro)
// trong computed; hiệu ứng chuyển động tắt ở property, không ở duration.
export const ReducedMotion: Story = {
  render: () => ({
    components: { Button },
    template: '<Button>Giảm chuyển động</Button>',
  }),
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button');
    const { cdp } = await import('vitest/browser');
    const session = cdp();
    // Kiểu CDPSession của vitest là interface rỗng (send có thật lúc runtime
    // nhưng thư viện chưa khai báo); narrow có kiểm soát, chỉ method dùng.
    const send = (
      session as unknown as {
        send: (
          method: string,
          params: Record<string, unknown>,
        ) => Promise<unknown>;
      }
    ).send.bind(session);
    const setMedia = (value: string) =>
      send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value }],
      });
    try {
      // Baseline: không reduce → property đầy đủ của `transition` (màu +
      // transform/scale cho press feedback).
      await setMedia('no-preference');
      await new Promise((resolve) => {
        requestAnimationFrame(() => {
          resolve(null);
        });
      });
      await expect(getComputedStyle(button).transitionProperty).toContain(
        'transform',
      );
      await expect(getComputedStyle(button).transitionProperty).toContain(
        'background-color',
      );
      await setMedia('reduce');
      await new Promise((resolve) => {
        requestAnimationFrame(() => {
          resolve(null);
        });
      });
      await expect(getComputedStyle(button).transitionProperty).toBe('none');
    } finally {
      await setMedia('');
    }
  },
};

// Hợp đồng phím đàn của press-key (foundation.css): nhấn xuống crisp — mọi
// segment micro/standard; thả ra cộng hưởng — segment transform về
// standard/spring, vượt đích một lần rồi ổn định; màu không bao giờ đi cùng
// spring. Press thật bằng chuột CDP của vitest (pointer qua Playwright page
// mouse → hit-test của trình duyệt kích hoạt đúng :active). Cơ chế giữ nhấn:
// keys '[MouseLeft>]'/'[/MouseLeft]' — cờ down/up thuần là no-op ở vitest
// 5.1.2 (provider chỉ dispatch qua keydef). Dùng coords thay target: selector
// path của vitest khớp nhầm trong frame khác và chuột không chạm nút.
export const KeystrokePress: Story = {
  render: () => ({
    components: { Button },
    template: '<Button>Lưu thay đổi</Button>',
  }),
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button');
    const { userEvent: realUserEvent } = await import('vitest/browser');
    const rootStyles = getComputedStyle(document.documentElement);
    const spring = rootStyles.getPropertyValue('--ecoma-ease-spring');
    const standard = rootStyles.getPropertyValue('--ecoma-ease-standard');
    // Tâm nút theo hệ tọa độ của chính document story: vitest tự map coords ra
    // trang ngoài qua frameElement (rect + transform scale) trước khi mouse.
    const rect = button.getBoundingClientRect();
    const pressPoint = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
    // Rest: segment transform của press-key dùng spring; màu vẫn standard.
    const rest = getComputedStyle(button);
    await expect(rest.transitionTimingFunction).toContain(spring);
    await expect(rest.transitionTimingFunction).toContain(standard);
    await expect(rest.transitionProperty).toContain('transform');
    // Giữ nhấn: :active thật do hit-test của trình duyệt kích hoạt — mọi
    // segment standard, spring vắng mặt; scale nhấn áp dụng (Tailwind v4
    // scale-95 chạy trên property `scale` độc lập, không phải transform).
    await realUserEvent.pointer([{ coords: pressPoint, keys: '[MouseLeft>]' }]);
    const active = getComputedStyle(button);
    await expect(
      active.transitionTimingFunction,
      'attack has no spring',
    ).not.toContain(spring);
    await expect(active.transitionTimingFunction).toContain(standard);
    await expect(active.scale).not.toBe('none');
    // Thả: quay lại pha thả cộng hưởng.
    await realUserEvent.pointer([{ keys: '[/MouseLeft]' }]);
    await expect(getComputedStyle(button).transitionTimingFunction).toContain(
      spring,
    );
  },
};

// Loading: spinner cung 90° quay (animate-ecoma-loader), aria-busy truyền đạt
// trạng thái cho AT, nút KHÔNG disabled, focus giữ nguyên, consumer click
// bị component chặn thay vì khóa nút.
export const Loading: Story = {
  render: () => ({
    components: { Button },
    template: '<Button loading>Lưu thay đổi</Button>',
  }),
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button');
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expect(button).toBeEnabled();
    const spinner = button.querySelector('svg');
    await expect(spinner).not.toBeNull();
    await expect(spinner).toHaveAttribute('aria-hidden', 'true');
    await expect(getComputedStyle(spinner as Element).animationName).toBe(
      'ecoma-loader-spin',
    );
  },
};

// Loading + prefers-reduced-motion: reduce, spinner KHÔNG quay
// (motion-safe gate) nhưng vẫn hiện rõ cung tĩnh; aria-busy giữ nguyên.
// Cùng cơ chế CDP với story ReducedMotion ở trên.
export const LoadingReducedMotion: Story = {
  render: () => ({
    components: { Button },
    template: '<Button loading>Xuất báo cáo</Button>',
  }),
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button');
    const spinner = button.querySelector('svg');
    await expect(spinner).not.toBeNull();
    const { cdp } = await import('vitest/browser');
    const session = cdp();
    const send = (
      session as unknown as {
        send: (
          method: string,
          params: Record<string, unknown>,
        ) => Promise<unknown>;
      }
    ).send.bind(session);
    const setMedia = (value: string) =>
      send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value }],
      });
    try {
      await setMedia('no-preference');
      await new Promise((resolve) => {
        requestAnimationFrame(() => {
          resolve(null);
        });
      });
      await expect(getComputedStyle(spinner as Element).animationName).toBe(
        'ecoma-loader-spin',
      );
      await setMedia('reduce');
      await new Promise((resolve) => {
        requestAnimationFrame(() => {
          resolve(null);
        });
      });
      await expect(getComputedStyle(spinner as Element).animationName).toBe(
        'none',
      );
      await expect(getComputedStyle(spinner as Element).opacity).toBe('1');
    } finally {
      await setMedia('');
    }
  },
};
