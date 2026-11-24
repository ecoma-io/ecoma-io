// Stories tiêu thụ public API qua tên package đúng như một app thật,
// chứng minh consumer không cần chạm vào source path nội bộ.
//
// Tổ chức theo 5 nhóm accessibility (quy chuẩn trong
// storybook/docs/accessibility.md):
//   A. Variants & sizes            — size (target size), dark.
//   B. Semantic & accessible names — label/for (reka tự đọc), aria-label.
//   C. Keyboard & focus            — Space/Enter toggle, focus-visible, trap.
//   D. Native behavior             — form hidden input, disabled, v-model.
//   E. Accessibility edge cases    — trạng thái checked phân biệt thật.
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import {
  contrastRatio,
  darkThemeClassName,
  parseCssColor,
  relativeLuminance,
} from '@ecoma-io/ui-foundation';
import { ref } from 'vue';

import { Switch } from '@ecoma-io/ui-switch';

const meta = {
  title: 'Primitives/Switch',
  component: Switch,
  tags: ['autodocs'],
  argTypes: {
    size: {
      control: 'select',
      options: ['sm', 'default', 'lg'],
      description: 'Kích thước track của Switch.',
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
} satisfies Meta<typeof Switch>;

export default meta;
type Story = StoryObj<typeof meta>;

// ─── A. Variants & sizes ─────────────────────────────────────────────────────

export const Sizes: Story = {
  render: () => ({
    components: { Switch },
    template: `<div class="flex flex-col gap-2">
      <Switch size="sm" aria-label="Switch nhỏ" />
      <Switch size="default" aria-label="Switch mặc định" />
      <Switch size="lg" aria-label="Switch lớn" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const switches = canvas.getAllByRole('switch');
    await expect(switches.length).toBe(3);
    // Target size 2.5.8: track nhỏ nhất cũng ≥24 CSS px cả hai chiều.
    for (const control of switches) {
      const { width, height } = control.getBoundingClientRect();
      await expect(height >= 24, `height ${height}`).toBe(true);
      await expect(width >= 24, `width ${width}`).toBe(true);
    }
    const small = switches[0];
    const medium = switches[1];
    const large = switches[2];
    if (!small || !medium || !large) {
      throw new Error('Sizes story must render exactly three switches');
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
    components: { Switch },
    setup: () => ({ darkThemeClassName }),
    template: `<div class="bg-background text-foreground p-4" :class="darkThemeClassName">
      <Switch aria-label="Chế độ tối" />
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
    components: { Switch },
    template: `<div class="flex items-center gap-2">
      <Switch id="ecoma-airplane" />
      <label for="ecoma-airplane">Chế độ máy bay</label>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // reka-ui đọc label[for=id] và tự đặt aria-label trên control, accessible
    // name lấy từ label hiển thị, không cần consumer nhét aria-label thủ công.
    const control = canvas.getByRole('switch');
    await expect(control).toHaveAccessibleName('Chế độ máy bay');
    await expect(control).toHaveAttribute('aria-label', 'Chế độ máy bay');
  },
};

export const AriaLabelFallback: Story = {
  render: () => ({
    components: { Switch },
    template:
      '<Switch aria-label="Tự động lưu" data-testid="autosave-switch" />',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Không có label hiển thị: aria-label phải cung cấp tên truy cập được.
    const control = canvas.getByRole('switch');
    await expect(control).toHaveAccessibleName('Tự động lưu');
    await expect(canvas.getByTestId('autosave-switch')).toBe(control);
  },
};

// ─── C. Keyboard & focus ─────────────────────────────────────────────────────

export const KeyboardToggle: Story = {
  render: () => ({
    components: { Switch },
    template: `<div class="flex flex-col gap-2 bg-background p-4">
      <Switch id="kb-first" aria-label="Bật nhận thông báo" />
      <Switch id="kb-second" aria-label="Bật chế độ im lặng" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = canvasElement.querySelector('div');
    if (!group) {
      throw new Error('KeyboardToggle story must render a group <div>');
    }
    const first = canvas.getByRole('switch', { name: 'Bật nhận thông báo' });
    const second = canvas.getByRole('switch', { name: 'Bật chế độ im lặng' });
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
    await userEvent.tab();
    await expect(second).toHaveFocus();
    // Tab vượt control cuối phải RỜI nhóm, không keyboard trap (2.1.2).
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
    components: { Switch },
    setup() {
      const submitted = ref<string | null>(null);
      const marketing = ref(false);
      const onSubmit = () => {
        // Hidden input OFF không gửi giá trị, chuẩn hoá về chuỗi rỗng,
        // đúng như FormData.get trả null khi OFF.
        submitted.value = marketing.value ? 'on' : '';
      };
      return { onSubmit, submitted, marketing };
    },
    template: `<form class="flex flex-col gap-2" @submit.prevent="onSubmit">
      <div class="flex items-center gap-2">
        <Switch id="ecoma-marketing" name="marketing" v-model="marketing" />
        <label for="ecoma-marketing">Nhận email tiếp thị</label>
      </div>
      <button type="submit">Lưu</button>
      <output v-if="submitted !== null" data-testid="form-result">{{ submitted }}</output>
    </form>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const control = canvas.getByRole('switch');
    const result = () => canvas.getByTestId('form-result').textContent;
    // Unchecked: hidden input render nhưng không gửi giá trị (checkbox OFF).
    // Handler hiển thị kết quả ra <output> để play quan sát mà không cần spy
    // mức module.
    await userEvent.click(canvas.getByText('Lưu'));
    await expect(result()).toBe('');
    await userEvent.click(control);
    await expect(control).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(canvas.getByText('Lưu'));
    await expect(result()).toBe('on');
  },
};

export const Disabled: Story = {
  render: () => ({
    components: { Switch },
    template: '<Switch disabled aria-label="Bị vô hiệu" data-testid="d" />',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const control = canvas.getByRole('switch');
    await expect(control).toBeDisabled();
    await userEvent.click(control);
    await expect(control).toHaveAttribute('aria-checked', 'false');
    await userEvent.keyboard(' ');
    await expect(control).toHaveAttribute('aria-checked', 'false');
  },
};

export const ModelBinding: Story = {
  // v-model chia sẻ một ref giữa hai switch: setup của render-object cho
  // reactive scope thật (ref ngoài component tĩnh không re-render mirror).
  render: () => ({
    components: { Switch },
    setup: () => {
      const shared = ref(false);
      return { shared };
    },
    template: `<div class="flex flex-col gap-2">
      <Switch aria-label="Nguồn" v-model="shared" />
      <Switch aria-label="Phản chiếu" v-model="shared" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Controlled qua v-model: bật ở một switch, state đẩy qua model và phản
    // chiếu ở switch thứ hai.
    const source = canvas.getByRole('switch', { name: 'Nguồn' });
    const mirror = canvas.getByRole('switch', { name: 'Phản chiếu' });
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

export const CheckedStateVisual: Story = {
  render: () => ({
    components: { Switch },
    template: `<div class="flex items-center gap-2">
      <Switch aria-label="Trạng thái tắt" data-testid="off" />
      <Switch aria-label="Trạng thái bật" model-value data-testid="on" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const off = canvas.getByTestId('off');
    const on = canvas.getByTestId('on');
    // Trạng thái bật/tắt phải phân biệt thật trên DOM: data-state và màu nền
    // track khác nhau (axe không kiểm tra màu track, pin bằng assertion).
    await expect(off.getAttribute('data-state')).toBe('unchecked');
    await expect(on.getAttribute('data-state')).toBe('checked');
    const offBg = getComputedStyle(off).backgroundColor;
    const onBg = getComputedStyle(on).backgroundColor;
    await expect(onBg).not.toBe(offBg);
    // aria-checked phản chiếu đúng trạng thái (4.1.2).
    await expect(off).toHaveAttribute('aria-checked', 'false');
    await expect(on).toHaveAttribute('aria-checked', 'true');
  },
};

export const LongLabelAssociation: Story = {
  render: () => ({
    components: { Switch },
    template: `<div class="flex items-center gap-2">
      <Switch id="ecoma-long-switch" />
      <label for="ecoma-long-switch">
        Giao diện tối tự động theo lịch máy chủ vùng miền
      </label>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Nhãn localization dài vẫn association đầy đủ: name không cắt cụt.
    const control = canvas.getByRole('switch');
    await expect(control).toHaveAccessibleName(
      'Giao diện tối tự động theo lịch máy chủ vùng miền',
    );
  },
};

// ─── F. Motion contract ──────────────────────────────────────────────────────

// Preset CDPSession.send của vitest/browser (chưa được khai báo kiểu).
type CdpLike = {
  send: (method: string, params: Record<string, unknown>) => Promise<unknown>;
};

const ms = (raw: string) => {
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`Unparseable duration: ${raw}`);
  }
  return raw.endsWith('ms') ? value : value * 1000;
};

const raf = () =>
  new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve(null);
    });
  });

// Thumb micro-interaction: trượt đúng duration-micro của Foundation, hướng
// theo direction (RTL trượt ngược, translate-x là property vật lý nên
// component phải mirror tường minh), reduced motion thì trạng thái vẫn đổi
// tức thời qua data-state.
export const ThumbMotion: Story = {
  render: () => ({
    components: { Switch },
    template: `<div class="flex flex-col gap-2 bg-background p-4">
      <div data-direction="ltr" dir="ltr">
        <Switch aria-label="Switch LTR" data-testid="ltr" />
      </div>
      <div data-direction="rtl" dir="rtl">
        <Switch aria-label="Switch RTL" data-testid="rtl" />
      </div>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const ltr = canvas.getByTestId('ltr');
    const rtl = canvas.getByTestId('rtl');
    const thumbOf = (root: Element) => root.querySelector('span');

    // duration-micro cho thumb (micro interaction đọc như tức thời).
    const ltrThumb = thumbOf(ltr);
    if (!ltrThumb) {
      throw new Error('switch must render a thumb element');
    }
    await expect(
      ms(getComputedStyle(ltrThumb).transitionDuration),
      'thumb uses duration-micro',
    ).toBe(
      ms(
        getComputedStyle(document.documentElement).getPropertyValue(
          '--ecoma-duration-micro',
        ),
      ),
    );

    // Toggle LTR: checked trượt sang phải (translate dương). Đợi transition
    // kết thúc qua Web Animations API rồi mới đọc vị trí cuối, không fixed
    // sleep, và không đọc giữa chừng transition (giá trị intermediate).
    await userEvent.click(ltr);
    await expect(ltr).toHaveAttribute('data-state', 'checked');
    await expect(ltr).toHaveAttribute('aria-checked', 'true');
    await Promise.all(
      (thumbOf(ltr) as Element).getAnimations().map((animation) => {
        return animation.finished;
      }),
    );
    const ltrTranslate = getComputedStyle(thumbOf(ltr) as Element).translate;
    await expect(ltrTranslate).toContain('20px'); // translate-x-5 = 20px

    await userEvent.click(rtl);
    await expect(rtl).toHaveAttribute('aria-checked', 'true');
    await Promise.all(
      (thumbOf(rtl) as Element).getAnimations().map((animation) => {
        return animation.finished;
      }),
    );
    const rtlTranslate = getComputedStyle(thumbOf(rtl) as Element).translate;
    await expect(rtlTranslate).toContain('-20px');

    // Reduced motion: không trượt có animation, nhưng aria-checked vẫn
    // phản chiếu tức thời (state không bao giờ chỉ được biểu đạt bằng motion).
    const { cdp } = await import('vitest/browser');
    const send = (cdp() as unknown as CdpLike).send.bind(cdp());
    const setMedia = (value: string) =>
      send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value }],
      });
    try {
      await setMedia('reduce');
      await raf();
      await expect(
        getComputedStyle(thumbOf(ltr) as Element).transitionProperty,
      ).toBe('none');
      await userEvent.click(ltr);
      await expect(ltr).toHaveAttribute('aria-checked', 'false');
    } finally {
      await setMedia('');
    }
  },
};
